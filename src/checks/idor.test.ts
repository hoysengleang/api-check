import { describe, expect, it } from "vitest";
import {
  collectionPathOf,
  idor,
  substitutePath,
} from "./idor.js";
import {
  fakeHttp,
  makeConfig,
  makeEndpoint,
  resp,
  type Handler,
} from "../../test/helpers.js";

const bothTokens = { a: "TA", b: "TB" };
const userEndpoint = () =>
  makeEndpoint({ path: "/users/{id}", pathParams: ["id"], requiresAuth: true });

/** Routes the collection list plus a per-token resource read. */
function router(resource: Handler): Handler {
  return (path, opts) => {
    if (path === "/users") {
      return resp({ status: 200, bodyText: JSON.stringify([{ id: "alice" }]) });
    }
    return resource(path, opts);
  };
}

describe("idor", () => {
  it("skips cleanly when both tokens aren't provided", async () => {
    const { client, calls } = fakeHttp(() => resp());
    const findings = await idor.run({
      endpoint: userEndpoint(),
      http: client,
      config: makeConfig({ tokens: { a: "only-a" } }),
    });
    expect(findings).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  it("does not apply to endpoints without an object id", async () => {
    const { client } = fakeHttp(() => resp());
    const findings = await idor.run({
      endpoint: makeEndpoint({ path: "/users" }),
      http: client,
      config: makeConfig({ tokens: bothTokens }),
    });
    expect(findings).toEqual([]);
  });

  it("fails when token B reads token A's resource (identical body)", async () => {
    const { client, calls } = fakeHttp(
      router(() => resp({ status: 200, bodyText: '{"id":"alice"}' })),
    );
    const findings = await idor.run({
      endpoint: userEndpoint(),
      http: client,
      config: makeConfig({ tokens: bothTokens }),
    });
    expect(findings[0]!.severity).toBe("fail");
    expect(findings[0]!.owaspRef).toBe("API1:2023");
    // one collection read + one read per token — no enumeration.
    expect(calls).toHaveLength(3);
  });

  it("passes a public endpoint that anyone can read without credentials", async () => {
    const { client, calls } = fakeHttp(
      router(() => resp({ status: 200, bodyText: '{"id":"alice"}' })),
    );
    const findings = await idor.run({
      endpoint: { ...userEndpoint(), requiresAuth: false },
      http: client,
      config: makeConfig({ tokens: bothTokens }),
    });
    expect(findings[0]?.severity).toBe("pass");
    // the anonymous read is of the same single id — still no enumeration.
    expect(calls.map((c) => [c.path, c.opts?.token])).toEqual([
      ["/users", "a"],
      ["/users/alice", "a"],
      ["/users/alice", "b"],
      ["/users/alice", "none"],
    ]);
  });

  it("still fails when the spec omits auth but the API requires it", async () => {
    const { client } = fakeHttp(
      router((_path, opts) =>
        opts?.token === "none"
          ? resp({ status: 401 })
          : resp({ status: 200, bodyText: '{"id":"alice"}' }),
      ),
    );
    const findings = await idor.run({
      endpoint: { ...userEndpoint(), requiresAuth: false },
      http: client,
      config: makeConfig({ tokens: bothTokens }),
    });
    expect(findings[0]?.severity).toBe("fail");
  });

  it("runs with custom auth headers instead of tokens", async () => {
    const { client } = fakeHttp(
      router(() => resp({ status: 200, bodyText: '{"id":"alice"}' })),
    );
    const findings = await idor.run({
      endpoint: userEndpoint(),
      http: client,
      config: makeConfig({
        authHeaders: { a: { "X-API-Key": "KA" }, b: { "X-API-Key": "KB" } },
      }),
    });
    expect(findings[0]?.severity).toBe("fail");
  });

  it("never uses a spec-provided value as the object id", async () => {
    const { client, calls } = fakeHttp(() => resp({ status: 500 }));
    const findings = await idor.run({
      endpoint: makeEndpoint({
        path: "/users/{id}",
        pathParams: ["id"],
        pathParamValues: new Map([["id", "spec-example"]]),
      }),
      http: client,
      config: makeConfig({ tokens: bothTokens }),
    });
    expect(findings[0]!.message).toContain("could not obtain an id");
    expect(calls.map((c) => c.path)).toEqual(["/users"]);
  });

  it("passes when token B is denied", async () => {
    const { client } = fakeHttp(
      router((_path, opts) =>
        opts?.token === "b"
          ? resp({ status: 403 })
          : resp({ status: 200, bodyText: '{"id":"alice"}' }),
      ),
    );
    const findings = await idor.run({
      endpoint: userEndpoint(),
      http: client,
      config: makeConfig({ tokens: bothTokens }),
    });
    expect(findings[0]!.severity).toBe("pass");
  });

  it("warns when token B gets 2xx but a different body", async () => {
    const { client } = fakeHttp(
      router((_path, opts) =>
        opts?.token === "b"
          ? resp({ status: 200, bodyText: '{"id":"bobs-own"}' })
          : resp({ status: 200, bodyText: '{"id":"alice"}' }),
      ),
    );
    const findings = await idor.run({
      endpoint: userEndpoint(),
      http: client,
      config: makeConfig({ tokens: bothTokens }),
    });
    expect(findings[0]!.severity).toBe("warn");
  });

  it("is inconclusive when no id can be obtained", async () => {
    const { client } = fakeHttp(() => resp({ status: 500 }));
    const findings = await idor.run({
      endpoint: userEndpoint(),
      http: client,
      config: makeConfig({ tokens: bothTokens }),
    });
    expect(findings[0]!.severity).toBe("warn");
    expect(findings[0]!.message).toContain("could not obtain an id");
  });
});

describe("idor path helpers", () => {
  it("derives a collection path by dropping a trailing id segment", () => {
    expect(collectionPathOf("/users/{id}")).toBe("/users");
    expect(collectionPathOf("/users")).toBeUndefined();
    expect(collectionPathOf("/orgs/{orgId}/users/{id}")).toBeUndefined();
  });

  it("substitutes the last param with the id and others with a placeholder", () => {
    expect(
      substitutePath(makeEndpoint({ path: "/users/{id}" }), "alice"),
    ).toBe("/users/alice");
    expect(
      substitutePath(
        makeEndpoint({ path: "/orgs/{orgId}/users/{id}" }),
        "alice",
      ),
    ).toBe("/orgs/1/users/alice");
  });

  it("uses spec values for parent params but never for the object id", () => {
    const endpoint = makeEndpoint({
      path: "/orgs/{orgId}/users/{id}",
      pathParamValues: new Map([
        ["orgId", "acme"],
        ["id", "spec-example"],
      ]),
    });
    expect(substitutePath(endpoint, "alice")).toBe("/orgs/acme/users/alice");
  });
});
