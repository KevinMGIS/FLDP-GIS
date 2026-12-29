"""Create compact major-route label anchors using the USGS generalized road layer."""
import json, math, re, subprocess, urllib.parse
from pathlib import Path

BASE="https://carto.nationalmap.gov/arcgis/rest/services/transportation/MapServer/9/query?"
PARAMS=dict(where="1=1",geometry="-84.5,26.5,-80,30.8",geometryType="esriGeometryEnvelope",inSR="4326",spatialRel="esriSpatialRelIntersects",f="json")
def fetch(**extra):
    result=json.loads(subprocess.check_output(["/usr/bin/curl","-fsSL","--max-time","45",BASE+urllib.parse.urlencode(dict(PARAMS,**extra))]))
    if "error" in result: raise RuntimeError(result["error"])
    return result
count=fetch(returnCountOnly="true")["count"]
routes={}
seen=set()
for offset in range(0,count,1000):
    page=fetch(outFields="OBJECTID,INTERSTATE,US_ROUTE,ST_ROUTE",returnGeometry="true",outSR="4326",geometryPrecision="5",maxAllowableOffset="0.0001",orderByFields="OBJECTID",resultOffset=offset,resultRecordCount=1000)
    for f in page["features"]:
        a=f["attributes"]
        assert a["OBJECTID"] not in seen
        seen.add(a["OBJECTID"])
        route=None
        for key,prefix in [("INTERSTATE","I-"),("US_ROUTE","US "),("ST_ROUTE","SR ")]:
            value=(a.get(key) or "").strip()
            if re.fullmatch(r"\d{1,4}[A-Z]?",value): route=prefix+value;break
        if not route: continue
        anchors=routes.setdefault(route,set())
        for path in f.get("geometry",{}).get("paths",[]):
            if len(path)<2:continue
            # Interpolate along the actual generalized road centerline. Even a very
            # short line has a midpoint; long segments get multiple candidates.
            for (x1,y1),(x2,y2) in zip(path,path[1:]):
                n=max(1,math.ceil(math.hypot(x2-x1,y2-y1)/0.018))
                for i in range(n):
                    t=(i+.5)/n
                    anchors.add((round(y1+(y2-y1)*t,5),round(x1+(x2-x1)*t,5)))
assert len(seen)==count,(len(seen),count)
# Quantize redundant nearby anchor positions to a ~500 m grid, retaining a
# true centerline point (not the center of the grid cell).
output=[]
for name,points in sorted(routes.items()):
    cells={}
    for lat,lon in sorted(points):
        cells.setdefault((round(lat/.005),round(lon/.005)),[lat,lon])
    output.append({"name":name,"points":list(cells.values())})
out=Path(__file__).resolve().parents[1]/"web/road-labels.js"
out.write_text("window.FLDP_ROAD_LABELS = "+json.dumps(output,separators=(",",":"))+";\n",encoding="utf-8")
print("USGS generalized road records:",count,"routes:",len(output),"anchors:",sum(len(r["points"]) for r in output),"bytes:",out.stat().st_size)
