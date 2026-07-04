import type { ScanCheck } from "./types.js";
import { shadowEndpoints } from "./shadow-endpoints.js";
import { inventoryDrift } from "./inventory-drift.js";

/**
 * The scan-level registry: checks that run ONCE over the whole endpoint set
 * (inventory / discovery), after the per-endpoint checks in `index.ts`.
 */
export const scanChecks: readonly ScanCheck[] = [
  shadowEndpoints,
  inventoryDrift,
];
