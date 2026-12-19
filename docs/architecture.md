# apicheck — Architecture

Read this when working on the pipeline plumbing (discovery, http client, the
runner that wires checks together, exit codes, CI). For per-check behavior see
`checks.md`; for the safety rules see `safety.md`.

## The pipeline

```
                ┌─────────────┐
 spec (file/URL)│  discovery  │  Endpoint[]
────────────────▶  openapi.ts ├───────────────┐
                └─────────────┘               │
                                              ▼
 CLI flags ──▶ config.ts ──▶ ScanConfig ──▶ runner ──▶ Finding[] ──▶ report
                                              ▲
                              http/client.ts ─┘ (shared, passed as context)
```

The **runner** (lives in `index.ts` for v1; extract to `src/runner.ts` if it
grows) is the only place that knows about all stages. It:

1. loads + validates config (zod),
2. calls discovery to get `Endpoint[]`,
3. for each endpoint, runs each registered check with a shared `CheckContext`,
4. collects all `Finding[]`,
5. hands them to the reporter(s),
6. sets the process exit code from the findings.

Nothing else crosses stage boundaries. A check never parses the spec; the
reporter never makes requests; discovery never prints.

## Domain types (src/types.ts)

Keep these small and stable — everything depends on them.

```typescript
export type HttpMethod = "GET" | "HEAD" | "OPTIONS" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface Endpoint {
  method: HttpMethod;
  path: string;              // "/users/{id}" — templated, as in the spec
  operationId?: string;
  requiresAuth: boolean;     // derived from the spec's security requirements
  pathParams: string[];      // ["id"] — names of {…} params in the path
  pathParamValues: ReadonlyMap<string, string>; // example values from the spec
  // room to grow: requestBody schema, declared responses, tags
}
```

`Finding`, `Severity`, `Check`, `CheckContext` live in `checks/types.ts` because
they are the check contract; `Endpoint` lives here because discovery and http
also use it.

## Discovery (src/discovery/openapi.ts)

- Use `SwaggerParser.dereference(spec)` so `$ref`s are resolved before we walk
  the tree. Accept a local path or an http(s) URL to the spec.
- Walk `paths` → each method → build one `Endpoint`.
- `requiresAuth`: true if the operation has a non-empty `security` array with no
  empty object in it (`{}` makes auth optional), or the
  document has a global `security` and the operation doesn't override it with
  `security: []`. Be careful: an operation-level `security: []` explicitly means
  "no auth", overriding a global requirement.
- `pathParams`: extract `{name}` tokens from the path string.
- Discovery must not throw on a merely unusual-but-valid spec; only throw if the
  spec fails to parse/validate. Surface a clean error the CLI can print.

Discovery returns a plain `Endpoint[]`. It performs zero network calls to the
target API (fetching the spec itself by URL is fine; hitting the API is the
runner/checks' job).

## HTTP client (src/http/client.ts)

A thin wrapper over undici that every check shares. Responsibilities:

- **Auth injection.** Given a token label (`"a"` | `"b"` | `"none"`), attach the
  right `Authorization` header (or none). Tokens come from config; checks pass a
  label, never a raw token.
- **Timeouts** (default ~10s) and **bounded retries** (default 1, only on
  connection errors — never retry to bypass a 429; a 429 is a *result*).
- **Self-throttle.** A global concurrency cap and a simple per-host minimum
  interval so a scan can't hammer a small box. The rate-limit check opts into a
  controlled burst via an explicit method, not by disabling the throttle.
- **Uniform return shape** so checks don't touch undici internals directly:

```typescript
export interface HttpResponse {
  status: number;
  headers: Record<string, string>;   // lower-cased keys
  bodyText: string;                  // read fully but size-capped
  elapsedMs: number;
}
```

- **Safety guard in the client itself:** default `request()` only allows GET /
  HEAD / OPTIONS. A separate, clearly named method (e.g. `unsafeRequest()`) is
  required to send other methods, so writes can never happen by accident and are
  greppable in review. v1 checks do not call `unsafeRequest`.

## Config (src/config.ts)

Define with zod, infer the type, validate at startup. Shape:

```typescript
const ScanConfig = z.object({
  baseUrl: z.string().url(),
  specPath: z.string(),               // file path or URL
  tokens: z.object({
    a: z.string().optional(),
    b: z.string().optional(),
  }).default({}),
  concurrency: z.number().int().positive().max(20).default(8),
  rateLimitBurst: z.number().int().positive().max(100).default(20),
  timeoutMs: z.number().int().positive().default(10_000),
  authorized: z.literal(true, {         // ownership affirmation — must be true
    errorMap: () => ({ message: "You must confirm you are authorized to scan this target." }),
  }),
  failOn: z.enum(["fail", "warn"]).default("fail"),
});
export type ScanConfig = z.infer<typeof ScanConfig>;
```

The `authorized` field is how the safety affirmation is enforced structurally:
the CLI sets it from the `--i-am-authorized` flag / prompt, and config validation
refuses to run without it.

## Reporting + exit code

- **terminal.ts**: group by endpoint or by severity; use chalk (✔ green pass, ⚠
  yellow warn, ✖ red fail); print a summary line with counts. Respect `NO_COLOR`.
- **json.ts**: emit `{ summary, findings }` as stable JSON to stdout when
  `--json` is set, so CI can parse it. Nothing else goes to stdout in JSON mode
  (spinners/logs go to stderr).
- **Exit code**: `1` if any finding meets or exceeds `failOn` severity, else `0`.
  `2` on a configuration or spec error, or when the scan tested nothing.
  This is what makes apicheck a real CI gate in Bitbucket Pipelines.

## CI usage (the intended deployment)

```yaml
# bitbucket-pipelines.yml (illustrative)
- step:
    name: API security scan
    script:
      - npx apicheck scan "$STAGING_URL" --spec openapi.json
        --token-a "$TOKEN_A" --token-b "$TOKEN_B"
        --i-am-authorized --json > apicheck-report.json
    artifacts:
      - apicheck-report.json
```

The scan fails the pipeline on any `fail` finding, giving you a security gate on
every deploy to staging.
