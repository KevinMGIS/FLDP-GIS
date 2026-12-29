#!/bin/sh
set -eu
# Set QGIS_APP if QGIS is installed at a different macOS location.
QGIS_APP="${QGIS_APP:-/Applications/QGIS-final-4_4_0.app/Contents}"
export PYTHONPATH="$QGIS_APP/Resources/python3.12:$QGIS_APP/Resources/python3.12/lib-dynload:$QGIS_APP/Resources/python3.12/site-packages"
export PROJ_DATA="$QGIS_APP/Resources/qgis/proj"
export PYTHONDONTWRITEBYTECODE=1
exec "$QGIS_APP/MacOS/python3.12" -B "$@"
