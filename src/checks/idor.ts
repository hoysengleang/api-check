import { hasIdentity } from "../identity.js";
import type { Endpoint } from "../types.js";
import type { Check, Finding } from "./types.js";
import { endpointLabel, pathParamValue } from "./types.js";

const NAME = "idor";
const OWASP = "API1:2023";

/**
 * API1:2023 — Broken Object Level Authorization.
 *
 * Non-destructive proof only: obtain ONE id that token A legitimately owns, then
 * read that same id as token B. If B reads A's resource, that's the finding.
 * Never enumerate ids, never harvest multiple records, never write. Skips
 * cleanly when both tokens aren't provided.
 */
export const idor: Check = {
  name: NAME,
  description:
    "Reads a single object as token A, then requests the same id as token B; flags when B can read A's resource.",

  async run(ctx): Promise<Finding[]> {
    const { endpoint, http, config } = ctx;

    // Skip cleanly without both identities, or when there's no object id.
    if (!hasIdentity(config, "a") || !hasIdentity(config, "b")) return [];
    if (endpoint.method !== "GET" || endpoint.pathParams.length === 0) return [];

    const label = endpointLabel(endpoint);
    const idParam = endpoint.pathParams[endpoint.pathParams.length - 1]!;

    // Step 1: obtain a single id A owns. Read the collection ONCE and take the
    // first element — no enumeration, no harvesting, nothing persisted.
    const collectionPath = collectionPathOf(endpoint.path);
    let idA: string | undefined;
    if (collectionPath) {
      const listRes = await http.request(collectionPath, { token: "a" });
      if (listRes.status >= 200 && listRes.status < 300) {
        idA = firstIdFrom(listRes.bodyText, idParam);
      }
    }
    if (idA === undefined) {
      return [warnFinding(label, "could not obtain an id owned by token A to test with")];
    }

    // Step 2: single cross-token read of that one id.
    const targetPath = substitutePath(endpoint, idA);
    const resA = await http.request(targetPath, { token: "a" });
    const resB = await http.request(targetPath, { token: "b" });

    if (resB.status >= 200 && resB.status < 300) {
      const aReadable = resA.status >= 200 && resA.status < 300;
      if (aReadable && resB.bodyText.length > 0 && resB.bodyText === resA.bodyText) {
        // Where the spec declares no auth, identical bodies are expected if the
        // object is public. One anonymous read of the same id tells them apart.
        if (!endpoint.requiresAuth) {
          const anon = await http.request(targetPath, { token: "none" });
          if (anon.status >= 200 && anon.status < 300 && anon.bodyText === resA.bodyText) {
            return [
              {
                check: NAME,
                endpoint: label,
                severity: "pass",
                message:
                  "public endpoint — the spec declares no auth and the object is readable without credentials",
                owaspRef: OWASP,
              },
            ];
          }
        }
        return [
          {
            check: NAME,
            endpoint: label,
            severity: "fail",
            message: `token B read token A's resource at ${targetPath} (identical response body) — broken object level authorization`,
            owaspRef: OWASP,
          },
        ];
      }
      return [
        warnFinding(
          label,
          `token B got ${resB.status} for A's resource ${targetPath} but the body differed — verify manually`,
        ),
      ];
    }

    if (resB.status === 403 || resB.status === 404) {
      return [
        {
          check: NAME,
          endpoint: label,
          severity: "pass",
          message: `token B correctly denied (${resB.status}) access to token A's resource`,
          owaspRef: OWASP,
        },
      ];
    }

    return [warnFinding(label, `token B got ${resB.status} for A's resource — inconclusive`)];
  },
};

function warnFinding(label: string, why: string): Finding {
  return {
    check: NAME,
    endpoint: label,
    severity: "warn",
    message: `inconclusive — ${why}`,
    owaspRef: OWASP,
  };
}

/**
 * Derive the collection path by dropping a trailing `/{param}` segment.
 * Returns undefined if the remaining path still contains templated params
 * (we won't guess how to fill them just to list).
 */
export function collectionPathOf(path: string): string | undefined {
  const collection = path.replace(/\/\{[^}]+\}\/?$/, "");
  if (collection === path || collection === "" || collection.includes("{")) {
    return undefined;
  }
  return collection;
}

/** Replace the last `{param}` with `id`; fill any other params from the spec. */
export function substitutePath(endpoint: Endpoint, id: string): string {
  let seenLast = false;
  const params = [...endpoint.path.matchAll(/\{[^}]+\}/g)].map((m) => m[0]);
  const lastToken = params[params.length - 1];
  return endpoint.path.replace(/\{[^}]+\}/g, (token) => {
    if (token === lastToken && !seenLast) {
      seenLast = true;
      return encodeURIComponent(id);
    }
    return pathParamValue(endpoint, token.slice(1, -1));
  });
}

function firstIdFrom(bodyText: string, idParam: string): string | undefined {
  let data: unknown;
  try {
    data = JSON.parse(bodyText);
  } catch {
    return undefined;
  }

  const list = Array.isArray(data)
    ? data
    : isRecord(data) && Array.isArray(data["data"])
      ? data["data"]
      : isRecord(data) && Array.isArray(data["items"])
        ? data["items"]
        : undefined;
  if (!list || list.length === 0) return undefined;

  const first = list[0];
  if (!isRecord(first)) return undefined;

  const candidate =
    first[idParam] ?? first["id"] ?? first["_id"] ?? first["uuid"];
  if (typeof candidate === "string" || typeof candidate === "number") {
    return String(candidate);
  }
  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
