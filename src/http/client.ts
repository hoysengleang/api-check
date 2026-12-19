import { request } from "undici";
import { hasAuthHeaders } from "../identity.js";
import { isSafeMethod, type HttpMethod } from "../types.js";
import { USER_AGENT } from "../version.js";

export type TokenLabel = "a" | "b" | "none";

/** Uniform response shape so checks never touch undici internals directly. */
export interface HttpResponse {
  status: number;
  /** Lower-cased header keys; multi-value headers joined with ", ". */
  headers: Record<string, string>;
  /**
   * Raw `Set-Cookie` values, kept as a list because joining them (they contain
   * commas in `Expires`) would corrupt cookie parsing.
   */
  setCookies: string[];
  /** Response body read fully but size-capped. */
  bodyText: string;
  elapsedMs: number;
}

export interface HttpRequestOptions {
  /** Safe methods only for the default `request()`. Defaults to GET. */
  method?: "GET" | "HEAD" | "OPTIONS";
  /** Which identity to send as. Defaults to "none" (no Authorization header). */
  token?: TokenLabel;
  headers?: Record<string, string>;
  /**
   * Skip the per-host pacing for this request so it can participate in a real
   * burst. Still bounded by the concurrency cap — this only removes the
   * inter-request delay, never the in-flight limit. Used by the rate-limit
   * check, whose whole purpose is a genuine (but hard-capped) burst; pacing a
   * burst would produce false negatives.
   */
  burst?: boolean;
}

export interface HttpClientOptions {
  baseUrl: string;
  tokens: { a?: string | undefined; b?: string | undefined };
  /**
   * Custom auth headers per identity. When non-blank for a label they REPLACE the
   * Bearer header derived from `tokens`, enabling API-key / cookie / custom
   * schemes (e.g. `{ a: { "x-api-key": "…" } }`).
   */
  authHeaders?: {
    a?: Record<string, string> | undefined;
    b?: Record<string, string> | undefined;
  };
  timeoutMs?: number;
  /** Minimum ms between the *starts* of two requests (per-host pacing). */
  minIntervalMs?: number;
  /** Max concurrent in-flight requests. */
  concurrency?: number;
  /** Cap on bytes read from a response body (default 256 KiB). */
  maxBodyBytes?: number;
  /** Retries on connection/timeout errors only — never to bypass a 429. */
  retries?: number;
}

/**
 * Append a spec path to the base URL, keeping the base's own path prefix.
 *
 * The origin always comes from `baseUrl`: the path is only ever placed after
 * `origin + prefix + "/"`, so one like `//other-host/x` can't send credentials
 * elsewhere. Dot segments that climb out of the prefix are refused.
 */
export function resolveUrl(baseUrl: string, path: string): string {
  const base = new URL(baseUrl);
  const root = `${base.origin}${base.pathname.replace(/\/+$/, "")}/`;
  const url = new URL(root + path.replace(/^[/\\]+/, "")).toString();
  if (!url.startsWith(root)) {
    throw new Error(`Refusing to request "${path}": it resolves outside the base URL`);
  }
  return url;
}

/**
 * A thin, shared wrapper over undici that every check uses.
 *
 * Safety guard: the default {@link request} permits only GET / HEAD / OPTIONS.
 * Any other method must go through {@link unsafeRequest}, so writes can never
 * happen by accident and are trivially greppable in review. v1 checks never call
 * `unsafeRequest`.
 */
export class HttpClient {
  private readonly baseUrl: string;
  private readonly tokens: { a?: string | undefined; b?: string | undefined };
  private readonly authHeaders: {
    a?: Record<string, string> | undefined;
    b?: Record<string, string> | undefined;
  };
  private readonly timeoutMs: number;
  private readonly minIntervalMs: number;
  private readonly concurrency: number;
  private readonly maxBodyBytes: number;
  private readonly retries: number;
  private readonly userAgent: string;

  private inFlight = 0;
  private readonly waiters: Array<() => void> = [];
  private paceChain: Promise<void> = Promise.resolve();
  private lastStartAt = 0;

  /** Requests made vs. fully answered, so a scan that reached nothing is visible. */
  readonly stats = { sent: 0, answered: 0 };

  constructor(opts: HttpClientOptions) {
    this.baseUrl = opts.baseUrl;
    this.tokens = opts.tokens;
    this.authHeaders = opts.authHeaders ?? {};
    this.timeoutMs = opts.timeoutMs ?? 10_000;
    this.minIntervalMs = Math.max(0, opts.minIntervalMs ?? 0);
    this.concurrency = Math.max(1, opts.concurrency ?? 8);
    this.maxBodyBytes = opts.maxBodyBytes ?? 256 * 1024;
    this.retries = Math.max(0, opts.retries ?? 1);
    this.userAgent = USER_AGENT;
  }

  /** Send a safe (GET/HEAD/OPTIONS) request. Throws if an unsafe method leaks in. */
  request(path: string, opts: HttpRequestOptions = {}): Promise<HttpResponse> {
    const method: HttpMethod = opts.method ?? "GET";
    if (!isSafeMethod(method)) {
      throw new Error(
        `Refusing to send unsafe method ${method} via request(); use unsafeRequest() explicitly.`,
      );
    }
    return this.dispatch(
      path,
      method,
      opts.token ?? "none",
      opts.headers,
      opts.burst ?? false,
    );
  }

  /**
   * Escape hatch for non-safe HTTP methods. Intentionally separate and clearly
   * named so mutating requests are impossible by accident and easy to find in
   * review. v1 checks MUST NOT call this.
   */
  unsafeRequest(
    path: string,
    opts: {
      method: HttpMethod;
      token?: TokenLabel;
      headers?: Record<string, string>;
    },
  ): Promise<HttpResponse> {
    // Writes are never bursted.
    return this.dispatch(
      path,
      opts.method,
      opts.token ?? "none",
      opts.headers,
      false,
    );
  }

  private async dispatch(
    path: string,
    method: HttpMethod,
    token: TokenLabel,
    extraHeaders: Record<string, string> | undefined,
    burst: boolean,
  ): Promise<HttpResponse> {
    const url = resolveUrl(this.baseUrl, path);
    const headers = this.buildHeaders(token, extraHeaders);
    this.stats.sent++;

    let lastErr: unknown;
    for (let attempt = 0; attempt <= this.retries; attempt++) {
      await this.acquireSlot();
      try {
        if (!burst) await this.pace();
        const started = performance.now();
        const res = await request(url, {
          method,
          headers,
          signal: AbortSignal.timeout(this.timeoutMs),
          maxRedirections: 0,
        });
        const bodyText = await readCapped(res.body, this.maxBodyBytes);
        this.stats.answered++;
        return {
          status: res.statusCode,
          headers: normalizeHeaders(res.headers),
          setCookies: extractSetCookies(res.headers["set-cookie"]),
          bodyText,
          elapsedMs: Math.round(performance.now() - started),
        };
      } catch (err) {
        // undici throws only on connection/timeout errors; HTTP statuses (incl.
        // 429/5xx) come back as responses and are never retried here.
        lastErr = err;
      } finally {
        this.releaseSlot();
      }
    }

    const msg = lastErr instanceof Error ? lastErr.message : String(lastErr);
    throw new Error(`Request to ${method} ${url} failed: ${msg}`);
  }

  private buildHeaders(
    token: TokenLabel,
    extra: Record<string, string> | undefined,
  ): Record<string, string> {
    const headers: Record<string, string> = {
      "user-agent": this.userAgent,
      ...(extra ?? {}),
    };
    if (token === "none") return headers;

    // Custom auth headers for this identity replace the default Bearer header.
    const custom = token === "a" ? this.authHeaders.a : this.authHeaders.b;
    if (hasAuthHeaders(custom)) {
      for (const [name, value] of Object.entries(custom)) {
        headers[name.toLowerCase()] = value;
      }
      return headers;
    }

    const raw = token === "a" ? this.tokens.a : this.tokens.b;
    if (raw) headers["authorization"] = `Bearer ${raw}`;
    return headers;
  }

  private async acquireSlot(): Promise<void> {
    if (this.inFlight >= this.concurrency) {
      await new Promise<void>((resolve) => this.waiters.push(resolve));
    }
    this.inFlight++;
  }

  private releaseSlot(): void {
    this.inFlight--;
    const next = this.waiters.shift();
    if (next) next();
  }

  /**
   * Space request *starts* at least `minIntervalMs` apart, serialized across all
   * callers via a promise chain so concurrent requests can't stampede the pacer.
   */
  private pace(): Promise<void> {
    if (this.minIntervalMs <= 0) return Promise.resolve();
    const wait = this.paceChain.then(async () => {
      const now = Date.now();
      const startAt = Math.max(now, this.lastStartAt + this.minIntervalMs);
      this.lastStartAt = startAt;
      const sleepMs = startAt - now;
      if (sleepMs > 0) await delay(sleepMs);
    });
    this.paceChain = wait.catch(() => undefined);
    return wait;
  }
}

type CappedBody = AsyncIterable<Buffer | Uint8Array> & {
  destroy?: (err?: Error) => void;
};

async function readCapped(body: CappedBody, maxBytes: number): Promise<string> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of body) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    if (total >= maxBytes) {
      body.destroy?.();
      break;
    }
    const remaining = maxBytes - total;
    chunks.push(buf.length > remaining ? buf.subarray(0, remaining) : buf);
    total += buf.length;
  }
  return Buffer.concat(chunks).toString("utf8");
}

function extractSetCookies(
  raw: string | string[] | undefined,
): string[] {
  if (raw === undefined) return [];
  return Array.isArray(raw) ? raw : [raw];
}

function normalizeHeaders(
  raw: Record<string, string | string[] | undefined>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (value === undefined) continue;
    out[key.toLowerCase()] = Array.isArray(value) ? value.join(", ") : value;
  }
  return out;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
