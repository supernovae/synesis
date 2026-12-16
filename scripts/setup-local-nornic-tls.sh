#!/usr/bin/env bash
# Create local-only trust material for the Compose RAG profile.
set -euo pipefail
cd "$(dirname "$0")/.."
root=.work/nornicdb
mkdir -p "$root/server" "$root/client"
if [[ -e "$root/server/tls.key" || -e "$root/server/tls.crt" || -e "$root/client/ca.crt" ]]; then
    echo "Existing NornicDB TLS files in $root. Refusing to overwrite them." >&2
    exit 1
fi

bundle="${SSL_CERT_FILE:-/etc/ssl/certs/ca-certificates.crt}"
if [[ ! -r "$bundle" ]]; then
    echo "Set SSL_CERT_FILE to your system CA bundle and retry." >&2
    exit 1
fi
openssl req -x509 -newkey rsa:3072 -nodes -days 365 -subj /CN=nornicdb \
    -addext 'subjectAltName=DNS:nornicdb,DNS:localhost,IP:127.0.0.1' \
    -keyout "$root/server/tls.key" -out "$root/server/tls.crt"
cat "$bundle" "$root/server/tls.crt" > "$root/client/ca.crt"
chmod 644 "$root/client/ca.crt"
