// Launch the recovered single-user planner without Docker, Podman or Kubernetes.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const entry = new URL('base/planner-ts/dist/src/index.js', root);
if (!existsSync(entry)) {
  console.error('Planner is not built. See docs/CONVERSATIONAL_RECOVERY.md for the build commands.');
  process.exit(1);
}

const env = {
  SYNESIS_PLANNER_TS_HEALTH_MONITOR_ENABLED: 'false',
  SYNESIS_PLANNER_TS_OPENWEBUI_EVENTS_ENABLED: 'false',
  SYNESIS_WEB_SEARCH_ENABLED: 'false',
  SYNESIS_NORNIC_URI: '',
  SYNESIS_NORNIC_HTTP_URL: '',
  ...process.env,
  // This launcher is for a single user; don't publish an unauthenticated planner.
  HOST: '127.0.0.1',
};
const packSettings = ['SYNESIS_LOCAL_PACK_LIBRARY', 'SYNESIS_LOCAL_PACK_ID', 'SYNESIS_LOCAL_PACK_VERSION'];
const args = ['--enable-source-maps'];
if (packSettings.some((key) => env[key])) {
  if (!packSettings.every((key) => env[key]) ||
      env.SYNESIS_EMBEDDER_URL?.trim() || env.SYNESIS_WEB_SEARCH_URL?.trim() ||
      env.SYNESIS_NORNIC_URI?.trim() || env.SYNESIS_NORNIC_HTTP_URL?.trim()) {
    throw new Error('Specify library, pack ID and version; do not mix local source packs with external retrieval in this profile.');
  }
  args.push('--import', fileURLToPath(new URL('scripts/register-local-pack.mjs', root)));
}
args.push(fileURLToPath(entry));
const child = spawn(process.execPath, args, {
  cwd: fileURLToPath(new URL('base/planner-ts/', root)),
  env,
  stdio: 'inherit',
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('error', (error) => {
  console.error(error.message);
  process.exitCode = 1;
});
child.on('exit', (code, signal) => { process.exitCode = code ?? (signal ? 1 : 0); });
