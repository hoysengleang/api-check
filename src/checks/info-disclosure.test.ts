import { describe, expect, it } from "vitest";
import { infoDisclosure } from "./info-disclosure.js";
import {
  fakeHttp,
  makeConfig,
  makeEndpoint,
  resp,
} from "../../test/helpers.js";

const run = (headers: Record<string, string>, bodyText = "") =>
  infoDisclosure.run({
    endpoint: makeEndpoint({ path: "/x" }),
    http: fakeHttp(() => resp({ headers, bodyText })).client,
    config: makeConfig(),
  });

describe("info-disclosure", () => {
  it("does not apply to non-GET endpoints", async () => {
    const { client, calls } = fakeHttp(() => resp());
    const findings = await infoDisclosure.run({
      endpoint: makeEndpoint({ method: "POST", path: "/orders" }),
      http: client,
      config: makeConfig(),
    });
    expect(findings).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  it("warns on an X-Powered-By header", async () => {
    const findings = await run({ "x-powered-by": "Express" });
    expect(findings[0]!.severity).toBe("warn");
    expect(findings[0]!.message).toContain("x-powered-by");
  });

  it("warns on a versioned Server header", async () => {
    const findings = await run({ server: "nginx/1.25.1" });
    expect(findings[0]!.severity).toBe("warn");
  });

  it("passes a Server header without a version", async () => {
    const findings = await run({ server: "cloudflare" });
    expect(findings[0]!.severity).toBe("pass");
  });

  it("warns on a stack trace in the body", async () => {
    const findings = await run(
      {},
      "TypeError: x is undefined\n    at handler (/app/server.js:42:10)",
    );
    expect(findings[0]!.severity).toBe("warn");
    expect(findings[0]!.message).toContain("stack trace");
  });

  it("passes a clean response", async () => {
    const findings = await run({ server: "nginx" }, '{"ok":true}');
    expect(findings[0]!.severity).toBe("pass");
  });
});
