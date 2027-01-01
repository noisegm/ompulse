#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
compiler="$(command -v "${BLOOD_30:-blood}")" || { echo "Blood 0.0.30 required. Set BLOOD_30 to its absolute path." >&2; exit 1; }
if [[ $compiler != /* ]]; then compiler="$PWD/$compiler"; fi
mkdir -p out
# A fresh Blood cache needs provenance receipts for both locked packages.
# Fetch the pinned dependencies without regenerating either package.lock.
for package in tools/code-index tools/agent; do
  (cd "$package" && "$compiler" pkg fetch)
done
bash tools/code-index/build-native.sh
(cd tools/code-index && "$compiler" build -o code-index)
(cd tools/agent && "$compiler" build -o agent)
install -m 755 tools/code-index/code-index out/code-index
# omp:// resolves the manual beside the installed executable.
install -m 644 tools/agent/README.md out/README.md
install -m 755 tools/agent/agent out/ompulse
# Remove only the alias made by earlier builds. Leave user-owned files alone.
if [[ -L out/code-agent && "$(readlink out/code-agent)" == ompulse ]]; then
  unlink out/code-agent
fi
echo "Ready in $PWD/out"
