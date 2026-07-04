import { describe, expect, it } from "vitest";
import { matchGlob, matchesAny } from "./glob.js";

describe("matchGlob", () => {
  it("matches literally when there are no wildcards", () => {
    expect(matchGlob("/users", "/users")).toBe(true);
    expect(matchGlob("/users", "/users/1")).toBe(false);
  });

  it("* matches within a segment but not across /", () => {
    expect(matchGlob("/users/*", "/users/1")).toBe(true);
    expect(matchGlob("/users/*", "/users/1/roles")).toBe(false);
  });

  it("** matches across segments", () => {
    expect(matchGlob("/admin/**", "/admin/users/1")).toBe(true);
    expect(matchGlob("/**", "/anything/at/all")).toBe(true);
  });

  it("? matches a single non-slash character", () => {
    expect(matchGlob("/v?", "/v1")).toBe(true);
    expect(matchGlob("/v?", "/v12")).toBe(false);
  });

  it("treats regex metacharacters literally", () => {
    expect(matchGlob("/users/{id}", "/users/{id}")).toBe(true);
    expect(matchGlob("/a.b", "/axb")).toBe(false);
  });
});

describe("matchesAny", () => {
  it("is false for an empty pattern list", () => {
    expect(matchesAny([], "/anything")).toBe(false);
  });

  it("is true when any pattern matches", () => {
    expect(matchesAny(["/health", "/admin/**"], "/admin/x")).toBe(true);
    expect(matchesAny(["/health", "/admin/**"], "/users")).toBe(false);
  });
});
