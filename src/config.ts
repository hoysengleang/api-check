import { z } from "zod";

/**
 * The validated scan configuration. Defined once as a zod schema; the TS type is
 * inferred via `z.infer` so there is never a hand-written parallel interface.
 *
 * The `authorized` field is how the safety affirmation is enforced structurally:
 * the CLI only sets it from an explicit `--i-am-authorized` flag, and validation
 * refuses to run without it.
 */
export const ScanConfigSchema = z.object({
  baseUrl: z.string().url("baseUrl must be a valid URL (e.g. https://staging.example.com)"),
  specPath: z.string().min(1, "A spec path or URL is required (--spec)"),
  tokens: z
    .object({
      a: z.string().optional(),
      b: z.string().optional(),
    })
    .default({}),
  /** Custom auth headers per identity — enables API-key/cookie/custom schemes. */
  authHeaders: z
    .object({
      a: z.record(z.string()).optional(),
      b: z.record(z.string()).optional(),
    })
    .default({}),
  /** Glob patterns; when non-empty, only matching paths are scanned. */
  include: z.array(z.string()).default([]),
  /** Glob patterns; matching paths are skipped (wins over include). */
  exclude: z.array(z.string()).default([]),
  /** Suppression rules ("check:endpointGlob") applied to findings. */
  ignore: z.array(z.string()).default([]),
  /** Check names; when non-empty, only these run. */
  only: z.array(z.string()).default([]),
  /** Check names that don't run (wins over only). */
  skip: z.array(z.string()).default([]),
  concurrency: z.number().int().positive().max(20).default(8),
  rateLimitBurst: z.number().int().positive().max(100).default(20),
  // The max is the longest delay a Node timer supports.
  timeoutMs: z.number().int().positive().max(2_147_483_647).default(10_000),
  failOn: z.enum(["fail", "warn"]).default("fail"),
  json: z.boolean().default(false),
  sarif: z.boolean().default(false),
  authorized: z.literal(true, {
    errorMap: () => ({
      message:
        "You must confirm you are authorized to scan this target. Pass --i-am-authorized.",
    }),
  }),
});

export type ScanConfig = z.infer<typeof ScanConfigSchema>;

/** The loosely-typed shape the CLI hands to {@link loadConfig}. */
export type RawScanConfig = {
  baseUrl?: unknown;
  specPath?: unknown;
  tokens?: { a?: string | undefined; b?: string | undefined };
  authHeaders?: {
    a?: Record<string, string> | undefined;
    b?: Record<string, string> | undefined;
  };
  include?: string[] | undefined;
  exclude?: string[] | undefined;
  ignore?: string[] | undefined;
  only?: string[] | undefined;
  skip?: string[] | undefined;
  concurrency?: number | undefined;
  rateLimitBurst?: number | undefined;
  timeoutMs?: number | undefined;
  failOn?: "fail" | "warn" | undefined;
  json?: boolean | undefined;
  sarif?: boolean | undefined;
  authorized?: true | undefined;
};

/**
 * Validate raw CLI input into a {@link ScanConfig}. Strips `undefined` values so
 * zod defaults apply, and throws a single readable error on failure.
 */
export function loadConfig(raw: RawScanConfig | Record<string, unknown>): ScanConfig {
  const cleaned = stripUndefined(raw as Record<string, unknown>);
  const result = ScanConfigSchema.safeParse(cleaned);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => {
        const path = issue.path.join(".");
        return path ? `${path}: ${issue.message}` : issue.message;
      })
      .join("; ");
    throw new Error(`Invalid configuration — ${details}`);
  }
  return result.data;
}

/** Remove keys whose value is `undefined` so schema defaults can kick in. */
function stripUndefined<T extends Record<string, unknown>>(obj: T): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value === undefined) continue;
    if (
      value &&
      typeof value === "object" &&
      !Array.isArray(value)
    ) {
      out[key] = stripUndefined(value as Record<string, unknown>);
    } else {
      out[key] = value;
    }
  }
  return out as Partial<T>;
}
