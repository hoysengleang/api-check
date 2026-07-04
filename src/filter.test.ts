import { describe, expect, it } from "vitest";
import { filterEndpoints, isPathAllowed } from "./filter.js";
import { makeEndpoint } from "../test/helpers.js";

describe("isPathAllowed", () => {
  it("allows everything with no filters", () => {
    expect(isPathAllowed("/anything", [], [])).toBe(true);
  });

  it("excludes take precedence over includes", () => {
    expect(isPathAllowed("/admin/x", ["/admin/**"], ["/admin/**"])).toBe(false);
  });

  it("only matching paths pass when includes are set", () => {
    expect(isPathAllowed("/v1/users", ["/v1/**"], [])).toBe(true);
    expect(isPathAllowed("/v2/users", ["/v1/**"], [])).toBe(false);
  });

  it("excludes remove otherwise-allowed paths", () => {
    expect(isPathAllowed("/internal", [], ["/internal"])).toBe(false);
  });
});

describe("filterEndpoints", () => {
  it("filters the endpoint list by include/exclude", () => {
    const endpoints = [
      makeEndpoint({ path: "/v1/users" }),
      makeEndpoint({ path: "/v1/admin" }),
      makeEndpoint({ path: "/v2/users" }),
    ];
    const kept = filterEndpoints(endpoints, ["/v1/**"], ["/v1/admin"]);
    expect(kept.map((e) => e.path)).toEqual(["/v1/users"]);
  });
});
