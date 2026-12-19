import { checks } from "../checks/index.js";
import { scanChecks } from "../checks/scan-index.js";
import type { Finding, Severity } from "../checks/types.js";
import { VERSION } from "../version.js";

/**
 * Minimal SARIF 2.1.0 output so findings flow into code-scanning dashboards
 * (GitHub/GitLab Security tabs, etc.). We model each check as a rule and each
 * problem finding as a result; passes are not surfaced (they aren't problems).
 *
 * Endpoints have no source file, so each result is anchored with a SARIF
 * logicalLocation (e.g. "GET /users/{id}") rather than a physical location.
 */

const SARIF_SCHEMA =
  "https://raw.githubusercontent.com/oasis-tcs/sarif-spec/master/Schemata/sarif-schema-2.1.0.json";
const TOOL_NAME = "apicheck";
const INFO_URI = "https://owasp.org/API-Security/";

export interface SarifRule {
  id: string;
  name: string;
  shortDescription: { text: string };
  helpUri: string;
}

export interface SarifResult {
  ruleId: string;
  level: "error" | "warning" | "note";
  message: { text: string };
  locations: Array<{
    logicalLocations: Array<{ fullyQualifiedName: string; kind: "member" }>;
  }>;
  properties: Record<string, string>;
}

export interface SarifRun {
  tool: {
    driver: {
      name: string;
      version: string;
      informationUri: string;
      rules: SarifRule[];
    };
  };
  results: SarifResult[];
}

export interface SarifLog {
  $schema: string;
  version: "2.1.0";
  runs: SarifRun[];
}

function levelFor(severity: Severity): SarifResult["level"] {
  if (severity === "fail") return "error";
  if (severity === "warn") return "warning";
  return "note";
}

export function buildSarifReport(findings: Finding[]): SarifLog {
  const rules: SarifRule[] = [...checks, ...scanChecks].map((check) => ({
    id: check.name,
    name: check.name,
    shortDescription: { text: check.description },
    helpUri: INFO_URI,
  }));

  const results: SarifResult[] = findings
    .filter((f) => f.severity !== "pass")
    .map((f) => ({
      ruleId: f.check,
      level: levelFor(f.severity),
      message: { text: f.message },
      locations: [
        {
          logicalLocations: [
            { fullyQualifiedName: f.endpoint, kind: "member" },
          ],
        },
      ],
      properties: {
        endpoint: f.endpoint,
        ...(f.owaspRef ? { owaspRef: f.owaspRef } : {}),
      },
    }));

  return {
    $schema: SARIF_SCHEMA,
    version: "2.1.0",
    runs: [
      {
        tool: {
          driver: {
            name: TOOL_NAME,
            version: VERSION,
            informationUri: INFO_URI,
            rules,
          },
        },
        results,
      },
    ],
  };
}

/** Emit SARIF to stdout. Like `--json`, nothing else may touch stdout. */
export function reportSarif(findings: Finding[]): void {
  process.stdout.write(
    JSON.stringify(buildSarifReport(findings), null, 2) + "\n",
  );
}
