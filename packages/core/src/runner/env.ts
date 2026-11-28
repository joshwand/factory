/** Variables every step child receives when the parent has them. */
export const BASE_ENV_ALLOW: readonly string[] = [
  "PATH",
  "HOME",
  "USER",
  "SHELL",
  "TMPDIR",
  "LANG",
  "TERM",
  "ASDF_DIR",
  "ASDF_DATA_DIR",
  "ASDF_CONFIG_FILE",
  "ASDF_DEFAULT_TOOL_VERSIONS_FILENAME",
];

/** Never passed, so the CLI uses its own login instead of API-key billing. */
export const ENV_DENY: readonly string[] = ["ANTHROPIC_API_KEY"];

/** Builds the child environment from an allowlist of names. */
export function buildChildEnv(source: NodeJS.ProcessEnv, extraAllow: readonly string[] = []): Record<string, string> {
  const env: Record<string, string> = {};
  for (const name of [...BASE_ENV_ALLOW, ...extraAllow]) {
    if (ENV_DENY.includes(name)) continue;
    const value = source[name];
    if (value !== undefined) env[name] = value;
  }
  return env;
}
