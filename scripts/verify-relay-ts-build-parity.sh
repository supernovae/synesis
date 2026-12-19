#!/usr/bin/env bash
# Mirrors base/relay-ts/Containerfile compile steps so CI and local runs catch
# missing workspace packages before docker build (e.g. @synesis/mcp-tools).
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
npm ci --ignore-scripts
npm run build --workspace=packages/synesis-auth-contracts
npm run build --workspace=packages/synesis-context-trust
npm run build --workspace=packages/synesis-mcp-tools
npm run build --workspace=packages/synesis-oidc-auth
npm run build --workspace=packages/synesis-telemetry
npm run build --workspace=packages/synesis-upper-harness
npm run build --workspace=base/relay-ts
for command in synesis-relay-acp synesis-yarn-acp; do
    test -x "node_modules/.bin/$command"
done
echo "ok: relay-ts build parity (Containerfile order)"
