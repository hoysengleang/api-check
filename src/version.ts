import pkg from "../package.json" with { type: "json" };

/**
 * Version and project URL, read from package.json so they are stated only once.
 * The build inlines the JSON into dist/index.js.
 */
export const VERSION = pkg.version;
export const USER_AGENT = `apicheck/${VERSION} (+${pkg.homepage.replace(/#.*$/, "")})`;
