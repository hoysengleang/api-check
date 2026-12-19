import SwaggerParser from "@apidevtools/swagger-parser";
import type { Endpoint, HttpMethod } from "../types.js";

const HTTP_METHODS: readonly HttpMethod[] = [
  "GET",
  "HEAD",
  "OPTIONS",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
];

/**
 * Turn an OpenAPI/Swagger spec (local path or http(s) URL) into a normalized
 * `Endpoint[]`. Refs are dereferenced first so we can walk a plain tree.
 *
 * This performs zero network calls against the *target API* — fetching the spec
 * itself by URL is fine; hitting the API is the runner/checks' job.
 */
export async function discoverEndpoints(specPath: string): Promise<Endpoint[]> {
  let parsed: unknown;
  try {
    parsed = await SwaggerParser.dereference(specPath);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed to parse OpenAPI spec at "${specPath}": ${msg}`);
  }

  const doc = asRecord(parsed);
  if (!doc) {
    throw new Error(`Spec at "${specPath}" did not parse into an object.`);
  }

  const globalSecurity = Array.isArray(doc.security) ? doc.security : undefined;
  const paths = asRecord(doc.paths) ?? {};

  const endpoints: Endpoint[] = [];
  for (const [path, rawItem] of Object.entries(paths)) {
    const pathItem = asRecord(rawItem);
    if (!pathItem) continue;

    for (const method of HTTP_METHODS) {
      const op = asRecord(pathItem[method.toLowerCase()]);
      if (!op) continue;

      endpoints.push({
        method,
        path,
        ...(typeof op.operationId === "string"
          ? { operationId: op.operationId }
          : {}),
        requiresAuth: operationRequiresAuth(op.security, globalSecurity),
        pathParams: extractPathParams(path),
        pathParamValues: collectPathParamValues(
          pathItem.parameters,
          op.parameters,
        ),
        deprecated: op.deprecated === true,
      });
    }
  }

  return endpoints;
}

/**
 * Decide whether an operation requires auth.
 *
 * - An operation-level `security: []` explicitly means "no auth" and overrides
 *   any global requirement.
 * - A non-empty operation-level `security` means auth is required, unless one of
 *   its alternatives is the empty object `{}`, which makes auth optional.
 * - With no operation-level `security`, fall back to the document's global
 *   `security`, read the same way.
 */
function operationRequiresAuth(
  operationSecurity: unknown,
  globalSecurity: unknown[] | undefined,
): boolean {
  const alternatives = Array.isArray(operationSecurity)
    ? operationSecurity
    : (globalSecurity ?? []);
  return alternatives.length > 0 && !alternatives.some(isEmptyObject);
}

function isEmptyObject(value: unknown): boolean {
  const record = asRecord(value);
  return record !== undefined && Object.keys(record).length === 0;
}

/**
 * Collect one example value per path parameter. An operation-level parameter
 * replaces the path-item parameter of the same name, as OpenAPI defines.
 */
function collectPathParamValues(
  pathItemParams: unknown,
  operationParams: unknown,
): Map<string, string> {
  const params = new Map<string, Record<string, unknown>>();
  for (const list of [pathItemParams, operationParams]) {
    if (!Array.isArray(list)) continue;
    for (const raw of list) {
      const param = asRecord(raw);
      if (param?.in === "path" && typeof param.name === "string") {
        params.set(param.name, param);
      }
    }
  }

  const values = new Map<string, string>();
  for (const [name, param] of params) {
    const value = exampleValue(param);
    if (value !== undefined) values.set(name, value);
  }
  return values;
}

/** The first usable value a parameter declares, most specific source first. */
function exampleValue(param: Record<string, unknown>): string | undefined {
  // Swagger 2 puts `default` and `enum` on the parameter itself.
  const schema = asRecord(param.schema) ?? param;
  const firstExample = asRecord(Object.values(asRecord(param.examples) ?? {})[0]);
  const candidates = [
    param.example,
    firstExample?.value,
    schema.example,
    schema.default,
    Array.isArray(schema.enum) ? schema.enum[0] : undefined,
  ];
  return candidates.map(toPathSegment).find((value) => value !== undefined);
}

/** A scalar as a string, or undefined if it can't stand as one path segment. */
function toPathSegment(value: unknown): string | undefined {
  if (!["string", "number", "boolean"].includes(typeof value)) return undefined;
  const text = String(value);
  // URL parsing drops dot segments, which would turn this into another path.
  return text === "" || text === "." || text === ".." ? undefined : text;
}

/** Extract `{name}` tokens from a templated path, e.g. "/users/{id}" → ["id"]. */
export function extractPathParams(path: string): string[] {
  const params: string[] = [];
  const re = /\{([^}]+)\}/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(path)) !== null) {
    const name = match[1];
    if (name !== undefined) params.push(name);
  }
  return params;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return undefined;
}
