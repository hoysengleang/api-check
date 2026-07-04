import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { discoverEndpoints, extractPathParams } from "./openapi.js";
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
