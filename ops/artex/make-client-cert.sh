#!/usr/bin/env bash
# ops/artex/make-client-cert.sh — the "more secure gate" for ARTEX.
#
# Creates a private Certificate Authority and a client certificate. Caddy
# (mutual TLS, see Caddyfile) refuses every HTTPS connection that does not
# present a cert signed by this CA — so the ARTEX login page, API and UI are
# unreachable from the internet without the key. This replaces relying on
# ARTEX's web sign-in as the internet-facing guard.
#
# Outputs (in this folder):
#   client-ca.crt   -> mounted into Caddy (public cert, safe to copy to the VPS)
#   client-ca.key   -> CA private key. KEEP IT OFF THE VPS. Back it up offline.
#   artex-client.p12-> import into your BROWSER / OS keychain (one per device)
#
# Re-run with a device name to mint more client certs from the same CA:
#   ./make-client-cert.sh laptop
#   ./make-client-cert.sh phone
# The CA is created once and reused; existing client certs stay valid.
set -euo pipefail
cd "$(dirname "$0")"

DEVICE="${1:-client}"
CA_DAYS="${CA_DAYS:-3650}"      # CA valid 10 years
CLIENT_DAYS="${CLIENT_DAYS:-825}" # client valid ~27 months (browser max)
CA_CN="ARTEX private gate CA"

need() { command -v "$1" >/dev/null 2>&1 || { echo "error: '$1' not found"; exit 1; }; }
need openssl

umask 077

# ---- 1. CA (create once, reuse after) --------------------------------------
if [ ! -f client-ca.key ] || [ ! -f client-ca.crt ]; then
  echo "==> creating a new client CA (client-ca.key / client-ca.crt)"
  openssl ecparam -name prime256v1 -genkey -noout -out client-ca.key
  openssl req -x509 -new -key client-ca.key -sha256 -days "$CA_DAYS" \
    -subj "/CN=${CA_CN}" -out client-ca.crt
  chmod 600 client-ca.key
  chmod 644 client-ca.crt
else
  echo "==> reusing existing CA (client-ca.crt)"
fi

# ---- 2. client cert signed by the CA ---------------------------------------
P12="artex-${DEVICE}.p12"
key="artex-${DEVICE}.key"
csr="artex-${DEVICE}.csr"
crt="artex-${DEVICE}.crt"

echo "==> issuing client certificate for device: ${DEVICE}"
openssl ecparam -name prime256v1 -genkey -noout -out "$key"
openssl req -new -key "$key" -subj "/CN=artex-${DEVICE}" -out "$csr"
# extendedKeyUsage=clientAuth is required for browsers to offer the cert.
openssl x509 -req -in "$csr" -CA client-ca.crt -CAkey client-ca.key \
  -CAcreateserial -days "$CLIENT_DAYS" -sha256 \
  -extfile <(printf 'extendedKeyUsage=clientAuth\nkeyUsage=digitalSignature\n') \
  -out "$crt"

# ---- 3. bundle as PKCS#12 for the browser ----------------------------------
echo ""
echo "Set an EXPORT PASSWORD for ${P12} (you'll type it once when importing):"
openssl pkcs12 -export -inkey "$key" -in "$crt" -certfile client-ca.crt \
  -name "ARTEX ${DEVICE}" -out "$P12"

rm -f "$csr" "$crt" "$key"
chmod 600 "$P12"

cat <<EOF

================================ done ======================================
Gate files written in: $(pwd)

  client-ca.crt    -> Caddy mounts this (compose already wired). Copy the WHOLE
                      ops/artex folder to the VPS, or at least this file, then
                      'docker compose up -d'. Safe to be on the server.
  client-ca.key    -> CA PRIVATE KEY. Do NOT put it on the VPS. Back it up
                      offline (password manager / encrypted disk). Anyone with
                      it can mint new gate certs.
  ${P12}  -> import into the device that should reach ARTEX:
       - Firefox: Settings -> Privacy & Security -> Certificates -> View
         Certificates -> Your Certificates -> Import -> pick the .p12
       - Chrome/Edge/Safari (macOS/Windows): double-click the .p12, add to the
         login/personal keychain/store.
       - iOS/Android: AirDrop/open the .p12, install the profile.
     The browser then offers this cert when you open https://<ARTEX_PUBLIC_HOST>.
     No cert = connection refused before any page loads.

Add more devices:  ./make-client-cert.sh phone
Revoke everything: delete client-ca.* and client-ca.srl, re-run, redeploy Caddy,
                   and re-import the new .p12 on each device.
============================================================================
EOF
