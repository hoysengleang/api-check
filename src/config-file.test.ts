import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { loadConfigFile, loadIgnoreFile } from "./config-file.js";

const dir = mkdtempSync(join(tmpdir(), "apicheck-"));

function write(name: string, content: string): string {
  const path = join(dir, name);
  writeFileSync(path, content, "utf8");
  return path;
}

afterAll(() => {
  // best-effort cleanup; tmp dirs are reaped by the OS anyway
});

describe("loadConfigFile", () => {
  it("returns {} when the default file is absent (no explicit path)", () => {
    // The repo root has no apicheck.config.json, so the default resolves to {}.
    expect(loadConfigFile()).toEqual({});
  });

  it("throws when an explicit file is missing", () => {
    expect(() => loadConfigFile(join(dir, "missing.json"))).toThrow(
      /not found/,
    );
  });

  it("parses a JSON object", () => {
    const path = write("ok.json", JSON.stringify({ concurrency: 4, include: ["/v1/**"] }));
    expect(loadConfigFile(path)).toEqual({ concurrency: 4, include: ["/v1/**"] });
  });

  it("throws on non-object JSON", () => {
    const path = write("arr.json", "[1,2,3]");
    expect(() => loadConfigFile(path)).toThrow(/must contain a JSON object/);
  });

  it("throws on malformed JSON", () => {
    const path = write("bad.json", "{ not json ");
    expect(() => loadConfigFile(path)).toThrow(/Failed to parse config file/);
  });
});

describe("loadIgnoreFile", () => {
  it("throws when an explicit file is missing", () => {
    expect(() => loadIgnoreFile(join(dir, "missing.ignore"))).toThrow(
      /not found/,
    );
  });

  it("reads cleaned rule lines", () => {
    const path = write(
      ".apicheckignore",
      ["# comment", "rate-limit:*", "", "*:GET /legacy"].join("\n"),
    );
    expect(loadIgnoreFile(path)).toEqual(["rate-limit:*", "*:GET /legacy"]);
  });
});
