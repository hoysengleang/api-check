import { describe, expect, it } from "vitest";
import { securityHeaders } from "./security-headers.js";
import {
  fakeHttp,
  makeConfig,
  makeEndpoint,
  resp,
} from "../../test/helpers.js";

const FULL_HEADERS = {
  "strict-transport-security": "max-age=31536000",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
};

describe("security-headers", () => {
  it("passes when all expected headers are present", async () => {
    const { client } = fakeHttp(() => resp({ headers: FULL_HEADERS }));
    const findings = await securityHeaders.run({
      endpoint: makeEndpoint({ path: "/widgets" }),
      http: client,
      config: makeConfig(),
    });
    expect(findings).toHaveLength(1);
    expect(findings[0]!.severity).toBe("pass");
    expect(findings[0]!.owaspRef).toBe("API8:2023");
  });

  it("warns and lists every missing header on an https target", async () => {
    const { client } = fakeHttp(() => resp({ headers: {} }));
    const findings = await securityHeaders.run({
      endpoint: makeEndpoint({ path: "/widgets" }),
      http: client,
      config: makeConfig({ baseUrl: "https://api.example.com" }),
    });
    expect(findings[0]!.severity).toBe("warn");
    expect(findings[0]!.message).toContain("HSTS");
    expect(findings[0]!.message).toContain("X-Content-Type-Options");
    expect(findings[0]!.message).toContain("X-Frame-Options");
  });

  it("does not require HSTS on an http target", async () => {
    const { client } = fakeHttp(() =>
      resp({
        headers: {
          "x-content-type-options": "nosniff",
          "x-frame-options": "DENY",
        },
      }),
    );
    const findings = await securityHeaders.run({
      endpoint: makeEndpoint({ path: "/widgets" }),
      http: client,
      config: makeConfig({ baseUrl: "http://api.example.com" }),
    });
    expect(findings[0]!.severity).toBe("pass");
  });

  it("flags permissive cache-control on a sensitive route", async () => {
    const { client } = fakeHttp(() => resp({ headers: FULL_HEADERS }));
    const findings = await securityHeaders.run({
      endpoint: makeEndpoint({ path: "/users/{id}", pathParams: ["id"] }),
      http: client,
      config: makeConfig(),
    });
    expect(findings[0]!.severity).toBe("warn");
    expect(findings[0]!.message).toContain("Cache-Control");
  });

  it("accepts CSP frame-ancestors as frame protection", async () => {
    const { client } = fakeHttp(() =>
      resp({
        headers: {
          "strict-transport-security": "max-age=1",
          "x-content-type-options": "nosniff",
          "content-security-policy": "frame-ancestors 'none'",
        },
      }),
    );
    const findings = await securityHeaders.run({
      endpoint: makeEndpoint({ path: "/widgets" }),
      http: client,
      config: makeConfig(),
    });
    expect(findings[0]!.severity).toBe("pass");
  });

  it("requests the concrete path with no auth", async () => {
    const { client, calls } = fakeHttp(() => resp({ headers: FULL_HEADERS }));
    await securityHeaders.run({
      endpoint: makeEndpoint({ path: "/users/{id}", pathParams: ["id"] }),
      http: client,
      config: makeConfig(),
    });
    expect(calls[0]!.path).toBe("/users/1");
    expect(calls[0]!.opts?.token).toBe("none");
  });
});
