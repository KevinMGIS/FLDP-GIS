"""Build the browser dataset from locally screened GIS layers. No network access."""
import argparse
import json
from collections import Counter
from pathlib import Path
from osgeo import ogr, osr

ogr.UseExceptions()
parser = argparse.ArgumentParser()
parser.add_argument("--gis-dir", type=Path, default=Path.home() / "Documents/GIS")
parser.add_argument("--output", type=Path, default=Path(__file__).resolve().parents[1] / "web/data/screening.js")
args = parser.parse_args()
target = osr.SpatialReference()
target.ImportFromEPSG(4326)
target.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
counties = {"Pasco": ("PARCEL_ID", "OWNER_NAME", "OWNER_NA_1"), "Hernando": ("PARCEL_NUM", "OWNER_NAME", "OWNER_NA_1"), "Citrus": ("ALTKEY", "OWN1", "OWN2")}
fields = {"gross":"GROSS_AC","wet":"WET_AC","water":"WATER_AC","upland":"UPLAND_AC","percent":"UPLAND_PCT","contiguous":"MAX_UPLAND","parts":"UPL_PARTS","unmapped":"UNMAP_AC","built":"BUILT_AC","nwiExtra":"NWI_EXTRA"}
def val(f, name):
    value = f.GetField(name)
    return str(value).strip() if value is not None else ""
def geometry(f, transform, display_tolerance=0):
    g = f.GetGeometryRef().Clone()
    if display_tolerance:
        g = g.SimplifyPreserveTopology(display_tolerance)
        if g is None or g.IsEmpty():
            g = f.GetGeometryRef().Clone()
    if g.Transform(transform) != 0:
        raise RuntimeError("Coordinate transform failed")
    raw = json.loads(g.ExportToJson(["COORDINATE_PRECISION=6"]))
    if raw["type"] not in ("Polygon", "MultiPolygon"):
        raise ValueError(raw["type"])
    return raw
def transform(layer):
    srs = layer.GetSpatialRef().Clone()
    srs.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
    return osr.CoordinateTransformation(srs, target)
def fc(features):
    return {"type": "FeatureCollection", "features": features}
def feature(f, t, properties, display_tolerance=0):
    return {"type": "Feature", "properties":properties, "geometry":geometry(f,t,display_tolerance)}
def join(*parts):
    return " ".join(x for x in parts if x and x != "0")
parcels, keys, stats = [], set(), {}
for county,(pid, own1, own2) in counties.items():
    ds = ogr.Open(str(args.gis_dir / f"{county}_100Ac_UplandScreen.shp"))
    layer = ds.GetLayer(); t = transform(layer)
    stats[county] = {"count":0,"contiguous100":0}
    for f in layer:
        parcel_id = val(f,pid); key = county + ":" + parcel_id
        assert key not in keys and parcel_id, key
        keys.add(key)
        protected = county=="Hernando" and val(f,"CONFIDENTI").upper() not in ("","N","NO","0")
        owner = " / ".join(dict.fromkeys(x for x in (val(f,own1),val(f,own2)) if x)) if not protected else "Protected record"
        if county=="Pasco":
            address = join(val(f,"SITE_ADDRE"),val(f,"SITE_CITY"))
        elif county=="Hernando":
            address = join(val(f,"SITUS_ADDR"),val(f,"SITUS_CITY"))
        else:
            address = join(*(val(f,x) for x in ["ADRNO","ADRDIR","ADRSTR","ADRSUF","CITYNAME"]))
        if protected: address = ""
        p = {"key":key,"county":county,"parcelId":parcel_id,"owner":owner,"address":address,"lookup":val(f,"PARCEL_KEY") if county=="Hernando" else parcel_id,"useCode":val(f,"DOR_STD"),"checkUse":val(f,"CHECK_USE")}
        p.update({out:round(float(f.GetField(src) or 0),6) for out,src in fields.items()})
        assert abs(p["gross"]-p["upland"]-p["wet"]-p["water"]-p["unmapped"])<0.003, key
        assert p["contiguous"]<=p["upland"]+0.003
        parcels.append(feature(f,t,p)); stats[county]["count"]+=1
        stats[county]["contiguous100"]+=int(p["contiguous"]>=100)
    ds=None
overlays={}
ds=ogr.Open(str(args.gis_dir/"Upland_Screening.gpkg"))
for name,layername in (("upland","upland_components"),("wet","parcel_mapped_wetlands"),("water","parcel_mapped_water"),("unknown","parcel_unmapped")):
    layer=ds.GetLayerByName(layername); t=transform(layer); result=[]
    for f in layer:
        key=val(f,"COUNTY")+":"+val(f,"PARCEL_ID")
        assert key in keys,(name,key)
        result.append(feature(f,t,{"key":key,"acres":round(float(f["AREA_AC"]),6),"rank":int(f["PART_RANK"] or 0)},display_tolerance=3.0))
    overlays[name]=fc(result)
data={"schema":1,"screened":"2026-12-29","stats":stats,"parcels":fc(parcels),**overlays}
args.output.parent.mkdir(parents=True,exist_ok=True)
tmp=args.output.with_suffix(".tmp")
tmp.write_text("window.PARCEL_SCREENING = "+json.dumps(data,ensure_ascii=True,separators=(",",":"),allow_nan=False)+";\n",encoding="utf-8")
tmp.replace(args.output)
print("Exported",len(parcels),"parcels",stats)
print("Overlay features:",{k:len(v["features"]) for k,v in overlays.items()})
print(f"{args.output.stat().st_size/1e6:.2f} MB")
