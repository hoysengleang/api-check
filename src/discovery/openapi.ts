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
 * - A non-empty operation-level `security` means auth is required.
 * - With no operation-level `security`, fall back to the document's global
 *   `security` (non-empty ⇒ required).
 */
function operationRequiresAuth(
  operationSecurity: unknown,
  globalSecurity: unknown[] | undefined,
): boolean {
  if (Array.isArray(operationSecurity)) {
    return operationSecurity.length > 0;
  }
  return Array.isArray(globalSecurity) && globalSecurity.length > 0;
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
