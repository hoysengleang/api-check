import { describe, expect, it } from "vitest";
import { makeConfig } from "../test/helpers.js";
import { hasIdentity } from "./identity.js";

describe("hasIdentity", () => {
  it("is true for a token or for custom auth headers, per label", () => {
    const config = makeConfig({
      tokens: { a: "TA" },
      authHeaders: { b: { "X-API-Key": "KB" } },
    });
    expect(hasIdentity(config, "a")).toBe(true);
    expect(hasIdentity(config, "b")).toBe(true);
    expect(hasIdentity(makeConfig({ tokens: { a: "TA" } }), "b")).toBe(false);
  });

  it("ignores empty credentials, e.g. from an unset CI variable", () => {
    expect(hasIdentity(makeConfig(), "a")).toBe(false);
    expect(hasIdentity(makeConfig({ tokens: { a: "" } }), "a")).toBe(false);
    expect(hasIdentity(makeConfig({ authHeaders: { a: {} } }), "a")).toBe(false);
    expect(
      hasIdentity(makeConfig({ authHeaders: { a: { "X-API-Key": " " } } }), "a"),
    ).toBe(false);
  });
});
