#!/usr/bin/env node
// Scaffold a new per-endpoint check: writes the check file + its test and
// registers it in src/checks/index.ts.
//
// Usage: npm run new-check -- <kebab-name> [OWASP-ref]
//   e.g. npm run new-check -- verbose-errors API8:2023
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const [kebab, owasp = "API8:2023"] = process.argv.slice(2);

if (!kebab || !/^[a-z][a-z0-9-]*$/.test(kebab)) {
  console.error(
    'Usage: npm run new-check -- <kebab-name> [OWASP-ref]\n' +
      'Example: npm run new-check -- verbose-errors API8:2023',
  );
  process.exit(1);
}

const camel = kebab.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase());
const checkPath = resolve(root, `src/checks/${kebab}.ts`);
const testPath = resolve(root, `src/checks/${kebab}.test.ts`);
const indexPath = resolve(root, "src/checks/index.ts");

if (existsSync(checkPath)) {
  console.error(`Refusing to overwrite existing file: ${checkPath}`);
  process.exit(1);
}

writeFileSync(checkPath, checkTemplate());
writeFileSync(testPath, testTemplate());
registerInIndex();

console.log(`Created:
  src/checks/${kebab}.ts
  src/checks/${kebab}.test.ts
Registered '${camel}' in src/checks/index.ts.

Next: implement run(), fill in the test, then run: npm run typecheck && npm test`);

function registerInIndex() {
  const lines = readFileSync(indexPath, "utf8").split("\n");

  let lastImport = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/^import .* from "\.\/.*\.js";$/.test(lines[i])) lastImport = i;
  }
  if (lastImport === -1) throw new Error("Could not find imports in index.ts");
  lines.splice(lastImport + 1, 0, `import { ${camel} } from "./${kebab}.js";`);

  const closing = lines.findIndex((l) => l.trim() === "];");
  if (closing === -1) throw new Error("Could not find the checks array in index.ts");
  lines.splice(closing, 0, `  ${camel},`);

  writeFileSync(indexPath, lines.join("\n"));
}

function checkTemplate() {
  return `import type { Check, Finding } from "./types.js";
import { concretePath, endpointLabel } from "./types.js";

const NAME = "${kebab}";
const OWASP = "${owasp}";

/**
 * ${owasp} — TODO: describe the weakness class this check finds. It must be
 * non-destructive: send only safe reads and observe the response.
 */
export const ${camel}: Check = {
  name: NAME,
  description: "TODO: one-line description of what this check finds.",

  async run(ctx): Promise<Finding[]> {
    const { endpoint, http } = ctx;
    if (endpoint.method !== "GET") return []; // safe reads only

    const label = endpointLabel(endpoint);
    const res = await http.request(concretePath(endpoint), {
      method: "GET",
      token: "none",
    });

    // TODO: inspect \`res\` and decide pass / warn / fail.
    void res;

    return [
      {
        check: NAME,
        endpoint: label,
        severity: "pass",
        message: "TODO: message",
        owaspRef: OWASP,
      },
    ];
  },
};
`;
}

function testTemplate() {
  return `import { describe, expect, it } from "vitest";
import { ${camel} } from "./${kebab}.js";
import {
  fakeHttp,
  makeConfig,
  makeEndpoint,
  resp,
} from "../../test/helpers.js";

describe("${kebab}", () => {
  it("TODO: describe the behavior", async () => {
    const { client } = fakeHttp(() => resp({ status: 200 }));
    const findings = await ${camel}.run({
      endpoint: makeEndpoint({ path: "/x" }),
      http: client,
      config: makeConfig(),
    });
    expect(findings[0]!.severity).toBe("pass"); // TODO: assert real behavior
  });
});
`;
}
