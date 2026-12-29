#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
# Bind only to the user's own machine, never the local network.
exec sh scripts/qgis-python.sh -m http.server "${1:-8765}" --bind 127.0.0.1 --directory web
