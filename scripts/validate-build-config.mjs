#!/usr/bin/env node

/**
 * Build-time configuration gate.
 *
 * Historically the fork release workflows passed `${{ vars.MAIN_VITE_* }}`
 * even when the fork had no such repository variables. The variables expanded
 * to empty strings, the app compiled, and every Hydra API request failed at
 * runtime. This script makes that failure loud at build time and prints the
 * values that will actually be baked into the package.
 *
 * Keep these defaults in sync with src/shared/service-endpoints.ts.
 */
const DEFAULTS = {
  MAIN_VITE_API_URL: "https://hydra-api-us-east-1.losbroxas.org",
  MAIN_VITE_AUTH_URL: "https://auth.hydra.losbroxas.org",
  MAIN_VITE_CHECKOUT_URL: "https://checkout.hydralauncher.gg",
  MAIN_VITE_EXTERNAL_RESOURCES_URL: "https://assets.hydralauncher.gg",
  RENDERER_VITE_EXTERNAL_RESOURCES_URL: "https://assets.hydralauncher.gg",
};

const OPTIONAL = ["MAIN_VITE_NIMBUS_API_URL", "MAIN_VITE_LAUNCHER_SUBDOMAIN"];

const isLoopback = (hostname) =>
  hostname === "localhost" ||
  hostname === "127.0.0.1" ||
  hostname === "[::1]" ||
  hostname === "::1";

const resolve = (name, value) => {
  const configured = value?.trim();
  if (!configured) {
    return { source: "default", resolved: DEFAULTS[name] };
  }

  let url;
  try {
    url = new URL(configured);
  } catch {
    return {
      source: "env",
      error: `${name} is not a valid absolute URL: ${JSON.stringify(configured)}`,
    };
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return {
      source: "env",
      error: `${name} must use http(s): ${configured}`,
    };
  }

  if (url.protocol === "http:" && !isLoopback(url.hostname)) {
    return {
      source: "env",
      error: `${name} must use https outside loopback: ${configured}`,
    };
  }

  return { source: "env", resolved: configured.replace(/\/+$/, "") };
};

const errors = [];
const rows = [];

for (const [name, fallback] of Object.entries(DEFAULTS)) {
  const result = resolve(name, process.env[name]);
  if (result.error) errors.push(result.error);
  rows.push({
    name,
    value: result.resolved ?? fallback,
    source: result.source,
  });
}

for (const name of OPTIONAL) {
  const value = process.env[name]?.trim();
  if (!value) {
    rows.push({ name, value: "(unset)", source: "optional" });
    continue;
  }
  try {
    new URL(value);
    rows.push({ name, value, source: "env" });
  } catch {
    errors.push(
      `${name} is set but is not a valid URL: ${JSON.stringify(value)}`
    );
  }
}

const nameWidth = Math.max(...rows.map((row) => row.name.length));
for (const row of rows) {
  console.log(`${row.name.padEnd(nameWidth)}  ${row.value}  [${row.source}]`);
}

if (errors.length > 0) {
  for (const error of errors) console.error(`ERROR: ${error}`);
  console.error(
    "\nSet the variable to a valid public URL, or unset it to use the verified default."
  );
  process.exit(1);
}

console.log("\nService configuration OK.");
