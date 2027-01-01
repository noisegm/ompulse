#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
BLOOD_23="${BLOOD_23:-blood}"
BLOOD_26="${BLOOD_26:-blood}"
mkdir -p out
compiler23="$(command -v "$BLOOD_23")"
compiler26="$(command -v "$BLOOD_26")"
bash tools/code-index/build-native.sh
(cd tools/code-index && "$compiler23" build -o code-index)
(cd tools/agent && "$compiler26" build -o agent)
install -m 755 tools/code-index/code-index out/code-index
install -m 755 tools/agent/agent out/ompulse
ln -sf ompulse out/code-agent
echo "Ready in $PWD/out"
