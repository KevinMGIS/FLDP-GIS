#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
# Copy an explicit allowlist of app files; never copy the acquisition dataset.
mkdir -p dist/data dist/vendor
cp web/index.html web/app.js web/styles.css dist/
cp web/vendor/leaflet.js web/vendor/leaflet.css web/vendor/LEAFLET-LICENSE.txt dist/vendor/
printf '%s\n' '// Screening data is intentionally not included in the public deployment.' > dist/data/screening.js
echo "Built public viewer in dist/ (no screening data)."
