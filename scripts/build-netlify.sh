#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
# Copy only the approved public viewer files and display dataset.
mkdir -p dist/data dist/vendor
cp web/index.html web/app.js web/styles.css web/road-labels.js dist/
cp web/vendor/leaflet.js web/vendor/leaflet.css web/vendor/LEAFLET-LICENSE.txt dist/vendor/
test -s web/data/screening.js
cp web/data/screening.js dist/data/screening.js
echo "Built public viewer in dist/ with screening data."
