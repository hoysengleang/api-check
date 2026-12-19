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
import type { Finding } from "./checks/types.js";
import { runChecks } from "./runner.js";
import { selectChecks } from "./select-checks.js";
import { VERSION } from "./version.js";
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
  .version(VERSION);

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
  .option("--only <check>", "Run only this check (repeatable)", collect, [])
  .option("--skip <check>", "Don't run this check; wins over --only (repeatable)", collect, [])
  .option("--concurrency <n>", "Max concurrent requests")
  .option("--rate-limit-burst <n>", "Burst size for rate-limit check")
  .option("--timeout <ms>", "Per-request timeout in ms")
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
      // Not process.exit(): it would cut off output still being written to a pipe.
      process.exitCode = decideExitCode(findings, config.failOn);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(chalk.red(`\nError: ${msg}`));
      process.exitCode = 2;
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
  set("concurrency", parseCount("--concurrency", opts.concurrency));
  set("rateLimitBurst", parseCount("--rate-limit-burst", opts.rateLimitBurst));
  set("timeoutMs", parseCount("--timeout", opts.timeout));
  set("failOn", opts.failOn);
  if (opts.json) set("json", true);
  if (opts.sarif) set("sarif", true);
  if (opts.iAmAuthorized) set("authorized", true);
  if (opts.include.length > 0) set("include", opts.include);
  if (opts.exclude.length > 0) set("exclude", opts.exclude);
  if (opts.only.length > 0) set("only", opts.only);
  if (opts.skip.length > 0) set("skip", opts.skip);

  const tokens = { ...asObject(file["tokens"]) };
  if (opts.tokenA !== undefined) tokens["a"] = opts.tokenA;
  if (opts.tokenB !== undefined) tokens["b"] = opts.tokenB;
  if (Object.keys(tokens).length > 0) merged["tokens"] = tokens;

  const authHeaders = { ...asObject(file["authHeaders"]) };
  const a = parseHeaders("--auth-header-a", opts.authHeaderA);
  const b = parseHeaders("--auth-header-b", opts.authHeaderB);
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
  const selected = selectChecks(config); // fail on a bad name before any request

  // In machine-output modes (JSON/SARIF), all human/log output goes to stderr
  // so stdout stays a single valid document.
  const machineOutput = config.json || config.sarif;
  const spinner = ora({
    stream: process.stderr,
    // ora loops forever clearing lines on a terminal that reports 0 columns.
    isEnabled: !machineOutput && process.stderr.columns !== 0,
  });

  spinner.start("Discovering endpoints from spec…");
  // A spinner left running after a failure would keep the process alive.
  const discovered = await discoverEndpoints(config.specPath).finally(() =>
    spinner.stop(),
  );
  const endpoints = filterEndpoints(discovered, config.include, config.exclude);
  const filteredNote =
    endpoints.length !== discovered.length
      ? ` (${endpoints.length} after filters)`
      : "";
  spinner.succeed(`Discovered ${discovered.length} endpoints${filteredNote}`);
  if (endpoints.length === 0) {
    throw new Error("No endpoints to scan — check the spec and --include/--exclude");
  }

  const http = new HttpClient({
    baseUrl: config.baseUrl,
    tokens: config.tokens,
    authHeaders: config.authHeaders,
    timeoutMs: config.timeoutMs,
    concurrency: config.concurrency,
    minIntervalMs: Math.floor(1000 / config.concurrency),
  });

  spinner.start(
    `Running ${selected.checks.length + selected.scanChecks.length} check(s) on ${endpoints.length} endpoint(s)…`,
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

  // A scan that tested nothing must not look like a clean one in CI.
  if (http.stats.sent > 0 && http.stats.answered === 0) {
    throw new Error(
      `No response from ${new URL(config.baseUrl).origin} — nothing was tested`,
    );
  }
  if (all.length === 0) {
    throw new Error(
      "Nothing was tested — no selected check applies (idor needs two identities, bfla needs identity B)",
    );
  }
  return kept;
}

/** The characters HTTP allows in a header name (RFC 9110 token). */
const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;

/** Strict, because parseInt would accept "8abc" as 8 and turn "abc" into NaN. */
function parseCount(flag: string, value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  if (!/^\d+$/.test(value) || Number(value) === 0) {
    throw new Error(`${flag} must be a positive whole number, got "${value}"`);
  }
  return Number(value);
}

/** Errors never include the input: a malformed header is often a bare secret. */
function parseHeaders(
  flag: string,
  items: string[],
): Record<string, string> | undefined {
  if (items.length === 0) return undefined;
  const out: Record<string, string> = {};
  for (const item of items) {
    const idx = item.indexOf(":");
    const name = item.slice(0, Math.max(idx, 0)).trim();
    const value = item.slice(idx + 1).trim();
    if (!HEADER_NAME.test(name)) {
      throw new Error(`${flag} must look like "Name: Value" (value hidden)`);
    }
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
  only: string[];
  skip: string[];
  concurrency?: string;
  rateLimitBurst?: string;
  timeout?: string;
  failOn?: "fail" | "warn";
  json?: boolean;
  sarif?: boolean;
  showPasses?: boolean;
  config?: string;
  ignoreFile?: string;
  iAmAuthorized?: boolean;
}

program.parseAsync();
