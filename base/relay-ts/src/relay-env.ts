/** Standalone clients and tools can run without loading the server schema. */
export function relayEnv(key: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  return env[`SYNESIS_RELAY_${key}`] ?? env[`SYNESIS_YARN_${key}`];
}
