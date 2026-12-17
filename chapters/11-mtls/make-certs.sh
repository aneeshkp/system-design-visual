#!/usr/bin/env bash
# Create throwaway certificates for the mTLS demo, valid for 2 days.
#   ca.crt / ca.key           demo certificate authority (the trust root)
#   server.crt / server.key   server cert, SAN localhost + 127.0.0.1
#   client.crt / client.key   client cert, SAN = a SPIFFE-style workload id
#   rogue-*                   a second CA and client cert the server must NOT trust
#
# Output goes to ./certs next to this script, which is gitignored.
# Never commit these files and never reuse them outside this demo.
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/certs"
DAYS=2
mkdir -p "$DIR"
cd "$DIR"
umask 077   # private keys readable only by you

newkey() {  # $1 = key file; EC P-256 keys are small and fast to generate
  openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out "$1" 2>/dev/null
}

make_ca() {  # $1 = name prefix, $2 = common name
  newkey "$1.key"
  openssl req -x509 -new -key "$1.key" -out "$1.crt" -days "$DAYS" -subj "/CN=$2" \
    -addext "basicConstraints=critical,CA:TRUE" \
    -addext "keyUsage=critical,keyCertSign,cRLSign" 2>/dev/null
}

sign_leaf() {  # $1 = name, $2 = CN, $3 = SAN, $4 = EKU, $5 = CA prefix
  newkey "$1.key"
  openssl req -new -key "$1.key" -out "$1.csr" -subj "/CN=$2" 2>/dev/null
  cat > "$1.ext" <<EXT
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature
extendedKeyUsage=$4
subjectAltName=$3
subjectKeyIdentifier=hash
authorityKeyIdentifier=keyid,issuer
EXT
  openssl x509 -req -in "$1.csr" -CA "$5.crt" -CAkey "$5.key" -CAcreateserial \
    -out "$1.crt" -days "$DAYS" -extfile "$1.ext" 2>/dev/null
  rm -f "$1.csr" "$1.ext"
}

make_ca ca "Study Demo CA"
sign_leaf server localhost "DNS:localhost,IP:127.0.0.1" serverAuth ca
sign_leaf client cart "URI:spiffe://cluster.local/ns/shop/sa/cart" clientAuth ca

make_ca rogue-ca "Rogue CA"
sign_leaf rogue-client intruder "URI:spiffe://cluster.local/ns/evil/sa/intruder" clientAuth rogue-ca

rm -f ./*.srl
chmod 644 ./*.crt

echo "Certificates written to $DIR"
for c in ca server client rogue-client; do
  printf '  %-13s ' "$c.crt"
  openssl x509 -in "$c.crt" -noout -subject -ext subjectAltName 2>/dev/null | tr '\n' ' ' | sed 's/  */ /g'
  echo
done
openssl verify -CAfile ca.crt server.crt client.crt
