#!/usr/bin/env node
import { Command } from "commander";
import ora from "ora";
import chalk from "chalk";
import { loadConfig, type ScanConfig } from "./config.js";
import { loadConfigFile, loadIgnoreFile } from "./config-file.js";
import { discoverEndpoints } from "./discovery/openapi.js";
import { filterEndpoints } from "./filter.js";
import { applyIgnores } from "./ignore.js";
import { HttpClient } from "./http/client.js";
import { checks } from "./checks/index.js";
import { scanChecks } from "./checks/scan-index.js";
import type { Finding } from "./checks/types.js";
import { runChecks } from "./runner.js";
import { reportTerminal } from "./report/terminal.js";
import { reportJson } from "./report/json.js";
import { reportSarif } from "./report/sarif.js";
import { decideExitCode } from "./exit-code.js";

const program = new Command();

program
  .name("apicheck")
  .description(
    "Non-destructive scanner for your OWN APIs (OWASP API Top 10).\n" +
      chalk.yellow(
        "Only scan systems you own or are explicitly authorized to test.",
      ),
  )
  .version("0.1.0");

const collect = (value: string, previous: string[]): string[] => [
  ...previous,
  value,
];

program
  .command("scan")
  .argument("[baseUrl]", "Base URL of the API to scan (or set it in the config file)")
  .option("--spec <path>", "Path or URL to the OpenAPI/Swagger spec")
  .option("--token-a <token>", "Bearer token for identity A (IDOR / auth checks)")
  .option("--token-b <token>", "Bearer token for identity B (IDOR check)")
  .option(
    "--auth-header-a <header>",
    'Custom auth header for identity A, "Name: Value" (repeatable)',
    collect,
    [],
  )
  .option(
    "--auth-header-b <header>",
    'Custom auth header for identity B, "Name: Value" (repeatable)',
    collect,
    [],
  )
  .option("--include <glob>", "Only scan paths matching this glob (repeatable)", collect, [])
  .option("--exclude <glob>", "Skip paths matching this glob (repeatable)", collect, [])
  .option("--concurrency <n>", "Max concurrent requests", (v) => parseInt(v, 10))
  .option("--rate-limit-burst <n>", "Burst size for rate-limit check", (v) =>
    parseInt(v, 10),
  )
  .option("--timeout <ms>", "Per-request timeout in ms", (v) => parseInt(v, 10))
  .option("--fail-on <sev>", "Exit non-zero on this severity or higher (fail|warn)")
  .option("--json", "Emit machine-readable JSON to stdout (for CI)")
  .option(
    "--sarif",
    "Emit SARIF 2.1.0 to stdout (for code-scanning dashboards)",
  )
  .option("--show-passes", "Also print passing findings")
  .option("--config <path>", "Path to a config file (default: apicheck.config.json)")
  .option("--ignore-file <path>", "Path to a suppression file (default: .apicheckignore)")
  .option(
    "--i-am-authorized",
    "Affirm you are authorized to scan the target (required)",
  )
  .action(async (baseUrl: string | undefined, opts: RawOpts) => {
    try {
      const config = loadConfig(mergeConfig(baseUrl, opts));
      const findings = await runScan(config, Boolean(opts.showPasses));
      process.exit(decideExitCode(findings, config.failOn));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(chalk.red(`\nError: ${msg}`));
      process.exit(2);
    }
  });

/** Merge config-file values (base) with CLI flags (override) into raw config. */
function mergeConfig(
  baseUrl: string | undefined,
  opts: RawOpts,
): Record<string, unknown> {
  const file = loadConfigFile(opts.config);
  const merged: Record<string, unknown> = { ...file };
  const set = (key: string, value: unknown): void => {
    if (value !== undefined) merged[key] = value;
  };

  set("baseUrl", baseUrl);
  set("specPath", opts.spec);
  set("concurrency", opts.concurrency);
  set("rateLimitBurst", opts.rateLimitBurst);
  set("timeoutMs", opts.timeout);
  set("failOn", opts.failOn);
  if (opts.json) set("json", true);
  if (opts.sarif) set("sarif", true);
  if (opts.iAmAuthorized) set("authorized", true);
  if (opts.include.length > 0) set("include", opts.include);
  if (opts.exclude.length > 0) set("exclude", opts.exclude);

  const tokens = { ...asObject(file["tokens"]) };
  if (opts.tokenA !== undefined) tokens["a"] = opts.tokenA;
  if (opts.tokenB !== undefined) tokens["b"] = opts.tokenB;
  if (Object.keys(tokens).length > 0) merged["tokens"] = tokens;

  const authHeaders = { ...asObject(file["authHeaders"]) };
  const a = parseHeaders(opts.authHeaderA);
  const b = parseHeaders(opts.authHeaderB);
  if (a) authHeaders["a"] = a;
  if (b) authHeaders["b"] = b;
  if (Object.keys(authHeaders).length > 0) merged["authHeaders"] = authHeaders;

  const ignore = [
    ...asStringArray(file["ignore"]),
    ...loadIgnoreFile(opts.ignoreFile),
  ];
  if (ignore.length > 0) merged["ignore"] = ignore;

  return merged;
}

async function runScan(
  config: ScanConfig,
  showPasses: boolean,
): Promise<Finding[]> {
  // In machine-output modes (JSON/SARIF), all human/log output goes to stderr
  // so stdout stays a single valid document.
  const machineOutput = config.json || config.sarif;
  const spinner = ora({ stream: process.stderr, isEnabled: !machineOutput });

  spinner.start("Discovering endpoints from spec…");
  const discovered = await discoverEndpoints(config.specPath);
  const endpoints = filterEndpoints(discovered, config.include, config.exclude);
  const filteredNote =
    endpoints.length !== discovered.length
      ? ` (${endpoints.length} after filters)`
      : "";
  spinner.succeed(`Discovered ${discovered.length} endpoints${filteredNote}`);

  const http = new HttpClient({
    baseUrl: config.baseUrl,
    tokens: config.tokens,
    authHeaders: config.authHeaders,
    timeoutMs: config.timeoutMs,
    concurrency: config.concurrency,
    minIntervalMs: Math.floor(1000 / config.concurrency),
  });

  spinner.start(
    `Running ${checks.length + scanChecks.length} check(s) on ${endpoints.length} endpoint(s)…`,
  );
  const all = await runChecks(endpoints, http, config);
  spinner.succeed("Scan complete");

  const { kept, suppressed } = applyIgnores(all, config.ignore);
  if (suppressed.length > 0 && !machineOutput) {
    spinner.info(
      chalk.dim(`${suppressed.length} finding(s) suppressed by ignore rules`),
    );
  }

  if (config.sarif) {
    reportSarif(kept);
  } else if (config.json) {
    reportJson(kept);
  } else {
    reportTerminal(kept, showPasses);
  }
  return kept;
}

function parseHeaders(items: string[]): Record<string, string> | undefined {
  if (items.length === 0) return undefined;
  const out: Record<string, string> = {};
  for (const item of items) {
    const idx = item.indexOf(":");
    if (idx === -1) {
      throw new Error(`Invalid auth header "${item}" — expected "Name: Value"`);
    }
    const name = item.slice(0, idx).trim();
    const value = item.slice(idx + 1).trim();
    if (name === "") throw new Error(`Invalid auth header "${item}"`);
    out[name] = value;
  }
  return out;
}

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

interface RawOpts {
  spec?: string;
  tokenA?: string;
  tokenB?: string;
  authHeaderA: string[];
  authHeaderB: string[];
  include: string[];
  exclude: string[];
  concurrency?: number;
  rateLimitBurst?: number;
  timeout?: number;
  failOn?: "fail" | "warn";
  json?: boolean;
  sarif?: boolean;
  showPasses?: boolean;
  config?: string;
  ignoreFile?: string;
  iAmAuthorized?: boolean;
}

program.parseAsync();
