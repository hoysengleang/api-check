// Standalone launcher for the mock API, used by the manual CLI smoke test.
// Run with: tsx test/e2e/serve.ts [port] [basePath]
import { startMockApi } from "./mock-api.js";

const port = Number(process.argv[2] ?? 4010);
const { baseUrl } = await startMockApi(port, process.argv[3]);
process.stdout.write(`mock-api listening at ${baseUrl}\n`);
