import chalk from "chalk";
import type { Finding, Severity } from "../checks/types.js";
import { summarizeFindings } from "./json.js";

const GLYPH: Record<Severity, string> = { pass: "✔", warn: "⚠", fail: "✖" };

function colorFor(severity: Severity): (s: string) => string {
  if (severity === "fail") return chalk.red;
  if (severity === "warn") return chalk.yellow;
  return chalk.green;
}

/** Chalk respects NO_COLOR and non-TTY output automatically. */
export function reportTerminal(findings: Finding[], showPasses: boolean): void {
  const visible = findings.filter((f) => showPasses || f.severity !== "pass");

  const lines = visible.map(formatLine);
  if (lines.length > 0) {
    process.stdout.write(lines.join("\n") + "\n");
  }

  const s = summarizeFindings(findings);
  const plural = s.endpoints === 1 ? "" : "s";
  const summary = `Scanned ${s.endpoints} endpoint${plural} · ${s.fail} fail · ${s.warn} warn · ${s.pass} pass`;
  process.stdout.write((lines.length > 0 ? "\n" : "") + chalk.bold(summary) + "\n");
}

function formatLine(f: Finding): string {
  const color = colorFor(f.severity);
  const glyph = color(GLYPH[f.severity]);
  const endpoint = f.endpoint.padEnd(26);
  const ref = f.owaspRef ? chalk.dim(` (${f.owaspRef})`) : "";
  return `${glyph} ${endpoint} ${f.message}${ref} ${chalk.dim(`[${f.check}]`)}`;
}
