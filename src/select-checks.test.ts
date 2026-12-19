import { describe, expect, it } from "vitest";
import { checks } from "./checks/index.js";
import { scanChecks } from "./checks/scan-index.js";
import { selectChecks } from "./select-checks.js";

function names(only: string[], skip: string[]): string[] {
  const selected = selectChecks({ only, skip });
  return [...selected.checks, ...selected.scanChecks].map((c) => c.name);
}

const all = [...checks, ...scanChecks].map((c) => c.name);

describe("selectChecks", () => {
  it("selects every check by default", () => {
    expect(names([], [])).toEqual(all);
  });

  it("limits to --only across per-endpoint and scan-level checks", () => {
    expect(names(["shadow-endpoints", "idor"], [])).toEqual(["idor", "shadow-endpoints"]);
  });

  it("drops --skip, which wins over --only", () => {
    const skip = ["rate-limit", "inventory-drift"];
    expect(names([], skip)).toEqual(all.filter((n) => !skip.includes(n)));
    expect(names(["idor", "cors"], ["cors"])).toEqual(["idor"]);
  });

  it.each([
    [["idro"], []],
    [[], ["idro"]],
    [["idor", "idro"], []],
    [["idor"], ["idro"]],
  ])("rejects an unknown name and lists the valid ones (only %j, skip %j)", (only, skip) => {
    expect(() => names(only, skip)).toThrow(/Unknown check.*"idro"/);
    for (const name of all) expect(() => names(only, skip)).toThrow(name);
  });

  it("refuses a selection that would run nothing", () => {
    expect(() => names(["idor"], ["idor"])).toThrow(/no checks/i);
  });
});
