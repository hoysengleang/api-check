import type { ScanConfig } from "../src/config.js";
import type {
  HttpClient,
  HttpRequestOptions,
  HttpResponse,
} from "../src/http/client.js";
import type { Endpoint } from "../src/types.js";

export type RequestCall = { path: string; opts: HttpRequestOptions | undefined };
export type Handler = (
  path: string,
  opts: HttpRequestOptions | undefined,
) => HttpResponse | Promise<HttpResponse>;

/**
 * A stand-in for {@link HttpClient} that records calls and returns whatever the
 * handler produces. Checks only ever touch `request()`, so `unsafeRequest`
 * deliberately throws — a v1 check calling it is a bug the test should catch.
 */
export function fakeHttp(handler: Handler): {
  client: HttpClient;
  calls: RequestCall[];
} {
  const calls: RequestCall[] = [];
  const client = {
    request(path: string, opts?: HttpRequestOptions): Promise<HttpResponse> {
      calls.push({ path, opts });
      return Promise.resolve(handler(path, opts));
    },
    unsafeRequest(): Promise<HttpResponse> {
      throw new Error("v1 checks must not call unsafeRequest()");
    },
  } as unknown as HttpClient;
  return { client, calls };
}

/** Build an {@link HttpResponse} with sensible defaults. */
export function resp(partial: Partial<HttpResponse> = {}): HttpResponse {
  return {
    status: 200,
    headers: {},
    setCookies: [],
    bodyText: "",
    elapsedMs: 1,
    ...partial,
  };
}

export function makeEndpoint(overrides: Partial<Endpoint> = {}): Endpoint {
  return {
    method: "GET",
    path: "/x",
    requiresAuth: false,
    pathParams: [],
    pathParamValues: new Map(),
    deprecated: false,
    ...overrides,
  };
}

export function makeConfig(overrides: Partial<ScanConfig> = {}): ScanConfig {
  return {
    baseUrl: "https://api.example.com",
    specPath: "spec.json",
    tokens: {},
    authHeaders: {},
    include: [],
    exclude: [],
    ignore: [],
    only: [],
    skip: [],
    concurrency: 8,
    rateLimitBurst: 20,
    timeoutMs: 10_000,
    failOn: "fail",
    json: false,
    sarif: false,
    authorized: true,
    ...overrides,
  };
}
