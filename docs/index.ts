#!/usr/bin/env node
import { Command } from "commander";
import ora from "ora";
import chalk from "chalk";
import { loadConfig, type ScanConfig } from "./config.js";
import { discoverEndpoints } from "./discovery/openapi.js";
import { HttpClient } from "./http/client.js";
import { checks } from "./checks/index.js";
import type { Finding } from "./checks/types.js";
import { reportTerminal } from "./report/terminal.js";
import { reportJson } from "./report/json.js";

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

program
  .command("scan")
  .argument("<baseUrl>", "Base URL of the API to scan")
  .requiredOption("--spec <path>", "Path or URL to the OpenAPI/Swagger spec")
  .option("--token-a <token>", "Bearer token for identity A (IDOR / auth checks)")
  .option("--token-b <token>", "Bearer token for identity B (IDOR check)")
  .option("--concurrency <n>", "Max concurrent requests", (v) => parseInt(v, 10))
  .option("--rate-limit-burst <n>", "Burst size for rate-limit check", (v) =>
    parseInt(v, 10),
  )
  .option("--timeout <ms>", "Per-request timeout in ms", (v) => parseInt(v, 10))
  .option("--fail-on <sev>", "Exit non-zero on this severity or higher", "fail")
  .option("--json", "Emit machine-readable JSON to stdout (for CI)")
  .option("--show-passes", "Also print passing findings")
  .option(
    "--i-am-authorized",
    "Affirm you are authorized to scan the target (required)",
  )
  .action(async (baseUrl: string, opts: RawOpts) => {
    try {
      const config = loadConfig({
        baseUrl,
        specPath: opts.spec,
        tokens: { a: opts.tokenA, b: opts.tokenB },
        concurrency: opts.concurrency,
        rateLimitBurst: opts.rateLimitBurst,
        timeoutMs: opts.timeout,
        failOn: opts.failOn,
        json: Boolean(opts.json),
        authorized: opts.iAmAuthorized === true ? true : undefined,
      });

      const findings = await runScan(config, Boolean(opts.showPasses));
      const exitCode = decideExitCode(findings, config.failOn);
      process.exit(exitCode);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(chalk.red(`\nError: ${msg}`));
      process.exit(2);
    }
  });

async function runScan(
  config: ScanConfig,
  showPasses: boolean,
): Promise<Finding[]> {
  // In JSON mode, all human/log output goes to stderr so stdout stays clean.
  const spinner = ora({ stream: process.stderr });

  spinner.start("Discovering endpoints from spec…");
  const endpoints = await discoverEndpoints(config.specPath);
  spinner.succeed(`Discovered ${endpoints.length} endpoints`);

  const http = new HttpClient({
    baseUrl: config.baseUrl,
    tokens: config.tokens,
    timeoutMs: config.timeoutMs,
    minIntervalMs: Math.floor(1000 / config.concurrency),
  });

  spinner.start(`Running ${checks.length} check(s)…`);
  const findings: Finding[] = [];
  for (const endpoint of endpoints) {
    for (const check of checks) {
      try {
        const results = await check.run({ endpoint, http, config });
        findings.push(...results);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        findings.push({
          check: check.name,
          endpoint: `${endpoint.method} ${endpoint.path}`,
          severity: "warn",
          message: `check errored: ${msg}`,
        });
      }
    }
  }
  spinner.succeed("Scan complete");

  if (config.json) {
    reportJson(findings);
  } else {
    reportTerminal(findings, showPasses);
  }
  return findings;
}

function decideExitCode(
  findings: Finding[],
  failOn: ScanConfig["failOn"],
): number {
  const triggers =
    failOn === "warn"
      ? (["warn", "fail"] as const)
      : (["fail"] as const);
  const hit = findings.some((f) =>
    (triggers as readonly string[]).includes(f.severity),
  );
  return hit ? 1 : 0;
}

interface RawOpts {
  spec: string;
  tokenA?: string;
  tokenB?: string;
  concurrency?: number;
  rateLimitBurst?: number;
  timeout?: number;
  failOn: "fail" | "warn";
  json?: boolean;
  showPasses?: boolean;
  iAmAuthorized?: boolean;
}

program.parseAsync();
