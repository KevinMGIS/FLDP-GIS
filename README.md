# FLDP GIS — Parcel Explorer

A buildless, local-first browser map for screening large undeveloped land in Pasco, Citrus and Hernando Counties. No GIS software is required for the viewer, and it does not need a database. The owner approved public access to the curated candidate data. The display-only dataset is tracked in Git; raw county GIS sources and browser-local shortlists are not.

## Open

Open **web/index.html** in a browser after generating the data. The map's imagery and road tiles require internet; parcel outlines, screening overlays, filters and the details are local. For best results and stable browser-local shortlist storage, start the local-only server:

    sh scripts/serve.sh

Visit http://127.0.0.1:8765/ . Stop with Ctrl+C. If port 8765 is in use, pass another port.

## Regenerate the data

On Kevin's QGIS Mac:

    sh scripts/qgis-python.sh scripts/export_data.py

Or in a Python environment with GDAL bindings:

    python scripts/export_data.py --gis-dir /path/to/GIS

The script reads the three **_100Ac_UplandScreen.shp** files and **Upland_Screening.gpkg**, exports only the display fields to **web/data/screening.js**, transforms to WGS84 longitude/latitude, checks that every overlay references a valid parcel, and reconciles mapped acreages. It never modifies the original data. Display geometry uses six decimal places; the detailed overlay polygons are simplified at 3 US survey feet for responsive display. Parcel boundaries are not simplified. Screening values use the original calculated acres, not the simplified display geometry.

## Features

- Candidate filters (county, owner, parcel identifier, site address, minimum gross and largest contiguous upland acreage)
- Rank results by largest contiguous upland, total upland, gross area, percentage or owner
- Aerial and topographic basemaps from USGS The National Map; toggle transportation and parcel overlays. At regional zoom, show one compact label per visible named major route, using USGS generalized road centerlines (regenerate with scripts/export_road_labels.py). At closer zooms, query detailed USGS road centerlines for sparse, deduplicated highway and street names; native service labels remain disabled at every zoom.
- Mapped wetlands, water, upland and unmapped area from the combined SWFWMD 2023 + NWI assessment
- Parcel details and county search links; Citrus individual record links
- Browser-local shortlist, CSV export (spreadsheet formula injection protected)
- Responsive interface with keyboard controls and a methodology dialog

Screening values do **not** represent surveyed or legally developable acres. Aerial imagery age varies. Access, flood hazard, zoning, easements, infrastructure, wetlands delineation, shape/width and environmental restrictions still need due diligence. For source methodology see Documents/GIS/Upland_Screening_Method.txt.

## Deployment

Netlify runs scripts/build-netlify.sh and publishes dist/. The build copies the approved viewer and display dataset, so all 399 records load automatically. If the bundled data is unavailable, visitors can import a screening file locally (not uploaded). Shortlists are stored only in each user's browser, not shared across users. No tracking or analytics. Third-party basemap requests are sent to USGS; no parcel IDs or owner names are sent by the application.

## Sources

- County property appraiser parcel data (Pasco, Citrus, Hernando)
- [SWFWMD 2023 Land Use/Land Cover](https://www45.swfwmd.state.fl.us/arcgis12/rest/services/OpenData/LandUseLandCoverPost2014/MapServer/3)
- [USFWS National Wetlands Inventory](https://www.fws.gov/program/national-wetlands-inventory/download-state-wetlands-data)
- [USGS The National Map](https://www.usgs.gov/the-national-map-data-delivery) imagery, topo and transportation services
- [Leaflet 1.9.4](https://leafletjs.com/download) vendored with its BSD license and official SHA256 checksums
