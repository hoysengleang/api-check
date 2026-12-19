import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { discoverEndpoints, extractPathParams } from "./openapi.js";
import { concretePath } from "../checks/types.js";
import type { Endpoint } from "../types.js";

const SPEC = fileURLToPath(
  new URL("../../test/fixtures/openapi.json", import.meta.url),
);

function find(
  endpoints: Endpoint[],
  method: string,
  path: string,
): Endpoint | undefined {
  return endpoints.find((e) => e.method === method && e.path === path);
}

const dir = mkdtempSync(join(tmpdir(), "apicheck-spec-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

let specCount = 0;
/** Discover from an inline spec: OpenAPI 3 unless `doc` carries `swagger`. */
async function discover(doc: Record<string, unknown>): Promise<Endpoint[]> {
  const file = join(dir, `spec-${specCount++}.json`);
  const header = "swagger" in doc ? {} : { openapi: "3.0.0" };
  const info = { title: "t", version: "1" };
  writeFileSync(file, JSON.stringify({ ...header, info, ...doc }));
  return discoverEndpoints(file);
}

describe("discoverEndpoints", () => {
  it("discovers every operation in the spec", async () => {
    const endpoints = await discoverEndpoints(SPEC);
    expect(endpoints).toHaveLength(8);
  });

  it("parses the deprecated flag", async () => {
    const endpoints = await discoverEndpoints(SPEC);
    expect(find(endpoints, "GET", "/legacy")!.deprecated).toBe(true);
    expect(find(endpoints, "GET", "/users")!.deprecated).toBe(false);
  });

  it("derives requiresAuth from global and operation-level security", async () => {
    const endpoints = await discoverEndpoints(SPEC);
    // global security applies…
    expect(find(endpoints, "GET", "/users")!.requiresAuth).toBe(true);
    expect(find(endpoints, "POST", "/orders")!.requiresAuth).toBe(true);
    // …unless an operation overrides with `security: []`.
    expect(find(endpoints, "GET", "/health")!.requiresAuth).toBe(false);
    expect(find(endpoints, "GET", "/public/info")!.requiresAuth).toBe(false);
  });

  it("extracts path params and operationId", async () => {
    const endpoints = await discoverEndpoints(SPEC);
    const getUser = find(endpoints, "GET", "/users/{id}")!;
    expect(getUser.pathParams).toEqual(["id"]);
    expect(getUser.operationId).toBe("getUser");
    expect(find(endpoints, "GET", "/users")!.pathParams).toEqual([]);
  });

  it("throws a clean error on an unparseable spec", async () => {
    await expect(discoverEndpoints("/no/such/spec.json")).rejects.toThrow(
      /Failed to parse OpenAPI spec/,
    );
  });
});

describe("extractPathParams", () => {
  it("pulls every {name} token", () => {
    expect(extractPathParams("/a/{x}/b/{y}")).toEqual(["x", "y"]);
    expect(extractPathParams("/no/params")).toEqual([]);
  });
});

describe("optional auth", () => {
  const responses = { "200": { description: "ok" } };
  const bearer = { bearer: [] };

  async function requiresAuth(
    operation: unknown[] | undefined,
    global?: unknown[],
  ): Promise<boolean> {
    const op = { responses, ...(operation ? { security: operation } : {}) };
    const [endpoint] = await discover({
      ...(global ? { security: global } : {}),
      paths: { "/x": { get: op } },
    });
    return endpoint!.requiresAuth;
  }

  it("treats an empty requirement object as optional auth", async () => {
    expect(await requiresAuth([{}, bearer])).toBe(false);
    expect(await requiresAuth([bearer, {}])).toBe(false);
    expect(await requiresAuth([{}])).toBe(false);
    expect(await requiresAuth(undefined, [{}, bearer])).toBe(false);
  });

  it("still requires auth when every alternative names a scheme", async () => {
    expect(await requiresAuth([bearer, { apiKey: [] }])).toBe(true);
    expect(await requiresAuth([bearer], [{}])).toBe(true);
  });
});

describe("path parameter values", () => {
  const responses = { "200": { description: "ok" } };

  async function concrete(
    parameter: Record<string, unknown>,
    doc: Record<string, unknown> = {},
  ): Promise<string> {
    const parameters = [{ name: "id", in: "path", required: true, ...parameter }];
    const [endpoint] = await discover({
      ...doc,
      paths: { "/items/{id}": { get: { parameters, responses } } },
    });
    return concretePath(endpoint!);
  }

  it("follows the precedence example > examples > schema example > default > enum", async () => {
    const schema = { type: "string", example: "C", default: "D", enum: ["E", "F"] };
    const examples = { first: { value: "B" }, second: { value: "B2" } };
    expect(await concrete({ example: "A", examples, schema })).toBe("/items/A");
    expect(await concrete({ examples, schema })).toBe("/items/B");
    expect(await concrete({ schema })).toBe("/items/C");
    expect(await concrete({ schema: { default: "D", enum: ["E"] } })).toBe("/items/D");
    expect(await concrete({ schema: { enum: ["E", "F"] } })).toBe("/items/E");
    expect(await concrete({ schema: { type: "string" } })).toBe("/items/1");
  });

  it("reads Swagger 2 parameters, which have no schema", async () => {
    const swagger = { swagger: "2.0" };
    expect(await concrete({ type: "string", default: "D", enum: ["E"] }, swagger)).toBe("/items/D");
    expect(await concrete({ type: "string", enum: ["E"] }, swagger)).toBe("/items/E");
    expect(await concrete({ type: "string" }, swagger)).toBe("/items/1");
  });

  it("keeps falsy values and skips ones that cannot be a path segment", async () => {
    expect(await concrete({ example: 0 })).toBe("/items/0");
    expect(await concrete({ example: false })).toBe("/items/false");
    for (const example of ["", ".", "..", null, { a: 1 }, ["x"]]) {
      expect(await concrete({ example, schema: { default: "D" } })).toBe("/items/D");
    }
  });

  it("URL-encodes values so they stay one path segment", async () => {
    expect(await concrete({ example: "../a b?c#d" })).toBe("/items/..%2Fa%20b%3Fc%23d");
    expect(await concrete({ example: "$&" })).toBe("/items/%24%26");
  });

  it("lets an operation-level parameter replace the path-item one", async () => {
    const param = (name: string, rest: object): object => ({
      name,
      in: "path",
      required: true,
      ...rest,
    });
    const endpoints = await discover({
      paths: {
        "/orgs/{org}/items/{id}": {
          parameters: [param("org", { example: "acme" }), param("id", { example: "shared" })],
          get: { parameters: [param("id", { example: "own" })], responses },
          head: {
            parameters: [{ name: "id", in: "query", example: "query" }],
            responses,
          },
        },
      },
    });
    expect(concretePath(find(endpoints, "GET", "/orgs/{org}/items/{id}")!)).toBe(
      "/orgs/acme/items/own",
    );
    expect(concretePath(find(endpoints, "HEAD", "/orgs/{org}/items/{id}")!)).toBe(
      "/orgs/acme/items/shared",
    );
  });

  it("resolves parameters declared through $ref", async () => {
    const endpoints = await discover({
      components: {
        parameters: { Id: { name: "id", in: "path", required: true, example: "ref" } },
      },
      paths: {
        "/items/{id}": {
          parameters: [{ $ref: "#/components/parameters/Id" }],
          get: { responses },
        },
      },
    });
    expect(concretePath(endpoints[0]!)).toBe("/items/ref");
  });
});
