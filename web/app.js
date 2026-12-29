/* FLDP Parcel Explorer - entirely local data & filtering. */
(() => {
"use strict";
const $ = id => document.getElementById(id);
function validDataset(data) {
  if (!data || data.schema!==1 || typeof data.screened!=="string") throw Error("Not a supported screening dataset.");
  const kinds=["parcels","upland","wet","water","unknown"];
  for(const k of kinds){
    if(data[k]?.type!=="FeatureCollection" || !Array.isArray(data[k].features)) throw Error("Missing "+k+" layer.");
    if(data[k].features.some(f=>f.type!=="Feature"||!f.properties||typeof f.properties.key!=="string"||!["Polygon","MultiPolygon"].includes(f.geometry?.type)||!Array.isArray(f.geometry.coordinates))) throw Error("Invalid feature in "+k+" layer.");
  }
  const p=data.parcels.features, keys=new Set(p.map(f=>f.properties.key));
  if(!p.length||keys.size!==p.length)throw Error("Empty or duplicate parcel identifiers.");
  for(const f of p){
    const a=f.properties;
    if(!["Pasco","Citrus","Hernando"].includes(a.county)||!["parcelId","owner","address","lookup","useCode","checkUse"].every(k=>typeof a[k]==="string")||!["gross","wet","water","upland","percent","contiguous","parts","unmapped","built","nwiExtra"].every(k=>Number.isFinite(a[k])&&a[k]>=0)||a.gross<=0)throw Error("Invalid parcel attributes.");
  }
  if(kinds.slice(1).some(k=>data[k].features.some(f=>!keys.has(f.properties.key))))throw Error("Unmatched overlay parcel.");
  return data;
}
function showLoader(message){
  document.body.classList.add("awaiting-data");
  $("load-panel").hidden=false;
  $("export-btn").disabled=true;
  if(message)$("load-message").textContent=message;
  $("screening-file").addEventListener("change",async()=>{
    const file=$("screening-file").files[0];if(!file)return;
    $("load-message").textContent="Reading screening file…";
    let parsed;
    try{
      if(file.size>40*1024*1024)throw Error("This file exceeds the 40 MB limit.");
      let content=(await file.text()).trim();
      const marker="window.PARCEL_SCREENING = ";
      if(content.startsWith(marker))content=content.slice(marker.length).replace(/;\s*$/,"");
      parsed=validDataset(JSON.parse(content));
    }catch(e){$("load-message").textContent="Unable to read this file: "+e.message;$("screening-file").value="";return;}
    $("load-panel").hidden=true;
    document.body.classList.remove("awaiting-data");
    init(parsed);
  });
}
function init(data) {
const features = data.parcels.features;
const byKey = new Map(features.map(f => [f.properties.key, f]));
const format = (x, digits=1) => Number(x).toLocaleString("en-US",{minimumFractionDigits:digits,maximumFractionDigits:digits});
const escapeHTML = value => String(value ?? "").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
const asText = value => String(value ?? "");
const fc = f => ({type:"FeatureCollection",features:f});
let saved;
try{saved=new Set(JSON.parse(localStorage.getItem("fldp-shortlist-v1")||"[]").filter(k=>byKey.has(k)));}catch{saved=new Set();}
let shortlisted=false, hideFlagged=false, selected=null, visible=features.slice();
const sidebar=document.querySelector(".sidebar");
function hideDetail(){sidebar.classList.remove("show-detail");$("detail").hidden=true;$("map-hint").hidden=false;}
$("total-count").textContent=features.length;
$("qualified-count").textContent=features.filter(f=>f.properties.contiguous>=100).length;
$("screen-date").textContent=new Date(data.screened+"T12:00:00").toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric"});
const map=L.map("map",{preferCanvas:true,minZoom:7,maxZoom:19,zoomControl:true}).setView([28.55,-82.42],9);
const panes={roads:350,roadLabels:440,upland:410,wet:415,water:420,unknown:425,parcels:450,selected:460};
for(const [name,z] of Object.entries(panes)){map.createPane(name);map.getPane(name).style.zIndex=z;}
for(const n of ["roads","roadLabels","upland","wet","water","unknown","selected"])map.getPane(n).style.pointerEvents="none";
const tnm="https://basemap.nationalmap.gov/arcgis/rest/services";
const usgs='<a href="https://www.usgs.gov/the-national-map-data-delivery" target="_blank" rel="noopener noreferrer">USGS The National Map</a>';
const aerial=L.tileLayer(tnm+"/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}",{attribution:usgs+" · NAIP / orthoimagery",maxNativeZoom:16,maxZoom:19});
const topo=L.tileLayer(tnm+"/USGSTopo/MapServer/tile/{z}/{y}/{x}",{attribution:usgs,maxNativeZoom:16,maxZoom:19});
// Render roads for the entire visible map, not one labeled image per 256px tile.
// ArcGIS can now place and de-duplicate route shields across the viewport.
function drawSparseRouteLabels(m,group){
  group.clearLayers();
  if(m.getZoom()>12)return;
  const size=m.getSize(),center=L.point(size.x/2,size.y/2),placed=[];
  const layersVisible=!$("layer-box").hidden;
  const routePriority=name=>name.startsWith("I-")?0:name.startsWith("US ")?1:2;
  const candidates=[];
  for(const route of (window.FLDP_ROAD_LABELS||[])){
    if(!/^(I-|US |SR )\d{1,4}[A-Z]?$/.test(route.name))continue;
    if(m.getZoom()<10&&routePriority(route.name)>1)continue;
    const inside=[];
    for(const latlng of route.points){
      if(!m.getBounds().contains(latlng))continue;
      const point=m.latLngToContainerPoint(latlng);
      if(point.x<40||point.y<45||point.x>size.x-40||point.y>size.y-45)continue;
      if(point.x>size.x-255&&point.y<(layersVisible?310:70))continue;
      inside.push({latlng,point,dist:point.distanceTo(center)});
    }
    if(inside.length){
      inside.sort((a,b)=>a.dist-b.dist);
      candidates.push({route,inside,priority:routePriority(route.name)});
    }
  }
  candidates.sort((a,b)=>a.priority-b.priority||b.inside.length-a.inside.length);
  const maxLabels=Math.max(6,Math.floor(size.x*size.y/44000));
  for(const c of candidates){
    if(placed.length>=maxLabels)break;
    const chosen=c.inside.find(x=>placed.every(y=>Math.abs(x.point.x-y.x)>78||Math.abs(x.point.y-y.y)>45));
    if(!chosen)continue;
    const style=c.priority===0?"interstate":c.priority===1?"us":"state";
    const icon=L.divIcon({className:"route-label "+style,html:"<span>"+c.route.name+"</span>",iconSize:[0,0],iconAnchor:[0,0]});
    L.marker(chosen.latlng,{icon,pane:"roadLabels",interactive:false,keyboard:false}).addTo(group);
    placed.push(chosen.point);
  }
}
const Roads=L.Layer.extend({
  options:{attribution:"Roads: "+usgs},
  onAdd(m){
    this.map=m;this.sequence=0;this.current=null;this.pending=null;this.labels=L.layerGroup().addTo(m);
    m.on("moveend zoomend resize",this.schedule,this);
    this.schedule();
  },
  onRemove(m){
    m.off("moveend zoomend resize",this.schedule,this);
    clearTimeout(this.timer);this.sequence++;
    if(this.pending)m.removeLayer(this.pending);
    if(this.current)m.removeLayer(this.current);
    if(this.labels)m.removeLayer(this.labels);
    this.pending=this.current=this.labels=null;
    this.map=null;
  },
  schedule(){
    clearTimeout(this.timer);
    this.timer=setTimeout(()=>this.refresh(),160);
  },
  refresh(){
    const m=this.map;
    if(!m)return;
    const sequence=++this.sequence;
    if(this.pending){m.removeLayer(this.pending);this.pending=null;}
    const bounds=m.getBounds(),size=m.getSize();
    if(size.x<1||size.y<1)return;
    const sw=L.CRS.EPSG3857.project(bounds.getSouthWest()),ne=L.CRS.EPSG3857.project(bounds.getNorthEast());
    const factor=Math.min(1,2048/Math.max(size.x,size.y));
    const width=Math.max(1,Math.round(size.x*factor)),height=Math.max(1,Math.round(size.y*factor));
    const bbox=[sw.x,sw.y,ne.x,ne.y].join(",");
    drawSparseRouteLabels(m,this.labels);
    const parameters={bbox,bboxSR:"3857",imageSR:"3857",size:width+","+height,format:"png32",transparent:"true",f:"image",dpi:"96"};
    // At regional scales keep road features but suppress USGS labels; one
    // label per route is drawn from the generalized centerline data.
    if(m.getZoom()<=12)parameters.layers="show:8,9,10,11,27,28,29,30,31,32,33,34";
    const url="https://carto.nationalmap.gov/arcgis/rest/services/transportation/MapServer/export?"+new URLSearchParams(parameters).toString();
    const image=L.imageOverlay(url,bounds,{pane:"roads",opacity:0,interactive:false});
    this.pending=image;
    image.on("load",()=>{
      if(this.map!==m||sequence!==this.sequence)return;
      if(this.current)m.removeLayer(this.current);
      image.setOpacity(1);this.current=image;this.pending=null;
    });
    image.on("error",()=>{
      if(this.map!==m||sequence!==this.sequence)return;
      m.removeLayer(image);this.pending=null;this.fire("tileerror");
    });
    image.addTo(m);
  }
});
const roads=new Roads();
function tileFailure(e) {
  $("map-status").hidden=false;
  $("map-status").textContent=e.target===roads?"The road overlay is temporarily unavailable. Try the Street / topo map.":"Some basemap tiles are unavailable. Parcel layers remain usable.";
}
for(const layer of [aerial,topo,roads])layer.on("tileerror",tileFailure);
aerial.addTo(map);roads.addTo(map);
L.control.scale({imperial:true,metric:false,position:"bottomleft"}).addTo(map);
const styles={
  parcels: {color:"#ffd06d",weight:2,opacity:1,fillColor:"#ffd06d",fillOpacity:.08},
  wet: {stroke:true,color:"#269ba7",weight:.65,fillColor:"#4bd3dc",fillOpacity:.48},
  water: {color:"#2e70c9",weight:.65,fillColor:"#4389eb",fillOpacity:.62},
  upland: {color:"#41934c",weight:.7,fillColor:"#82d188",fillOpacity:.38},
  unknown:{color:"#8e6ad3",weight:.65,fillColor:"#bca7f6",fillOpacity:.55},
  selected:{color:"#fff7dc",weight:4,opacity:1,fill:false,dashArray:"8 5"}
};
const overlays={};
for(const n of ["wet","water","upland","unknown"]){
  overlays[n]=L.geoJSON(null,{pane:n,style:styles[n],interactive:false});
}
overlays.wet.addTo(map);overlays.water.addTo(map);
const outlines=L.geoJSON(null,{pane:"parcels",style:styles.parcels,onEachFeature(f,layer){
  layer.on("click",()=>select(f.properties.key,true));
  layer.on("mouseover",()=>{if(selected!==f.properties.key){layer.setStyle({weight:3,color:"#fff2b8",fillOpacity:.12});}});
  layer.on("mouseout",()=>{if(selected!==f.properties.key)layer.setStyle(styles.parcels);});
  const tip=document.createElement("div");
  tip.textContent=f.properties.owner+" · "+format(f.properties.contiguous)+" contiguous ac";
  layer.bindTooltip(tip,{sticky:true,direction:"top"});
}}).addTo(map);
const chosen=L.geoJSON(null,{pane:"selected",style:styles.selected,interactive:false}).addTo(map);
const layerMap={roads,parcels:outlines,...overlays};
for(const input of document.querySelectorAll("[data-layer]")){
 input.addEventListener("change",()=>{const layer=layerMap[input.dataset.layer];if(input.checked)layer.addTo(map);else map.removeLayer(layer);});
}
$("basemap").addEventListener("change",()=>{
  for(const l of [aerial,topo])map.removeLayer(l);
  const kind=$("basemap").value;
  $("map-status").hidden=true;
  if(kind==="aerial")aerial.addTo(map);if(kind==="topo")topo.addTo(map);
  // Topographic basemap already includes named roads.
});
$("layers-btn").addEventListener("click",()=>{
  const box=$("layer-box");box.hidden=!box.hidden;$("layers-btn").setAttribute("aria-expanded",String(!box.hidden));
});
if(matchMedia("(max-width:680px)").matches){$("layer-box").hidden=true;$("layers-btn").setAttribute("aria-expanded","false");}
function saveState(){
  try{localStorage.setItem("fldp-shortlist-v1",JSON.stringify([...saved]));}
  catch{console.warn("Browser storage unavailable; shortlist is session-only.");}
  $("saved-count").textContent=saved.size;
  $("export-btn").disabled=saved.size===0;
}
function toggleSave(key){
  if(saved.has(key))saved.delete(key);else saved.add(key);
  saveState();applyFilters(false);
}
function min(id){const n=parseFloat($(id).value);return Number.isFinite(n)?Math.max(0,n):0;}
function filterFeatures() {
  const query=$("search").value.trim().toLowerCase();
  const county=$("county").value;
  const gross=min("gross"), contiguous=min("contiguous");
  const sort=$("sort").value;
  const parts=query.split(/\s+/).filter(Boolean);
  return features.filter(f=>{
    const p=f.properties;
    const hay=[p.owner,p.parcelId,p.lookup,p.address,p.county].join(" ").toLowerCase();
    return (!county||p.county===county)&&p.gross>=gross&&p.contiguous>=contiguous&&(!shortlisted||saved.has(p.key))&&(!hideFlagged||!p.checkUse)&&parts.every(w=>hay.includes(w));
  }).sort((a,b)=>sort==="owner"?a.properties.owner.localeCompare(b.properties.owner)||a.properties.key.localeCompare(b.properties.key):b.properties[sort]-a.properties[sort]||a.properties.key.localeCompare(b.properties.key));
}
function renderList(){
  const scroll=$("results").scrollTop;
  const fragment=document.createDocumentFragment();
  for(const f of visible){
    const p=f.properties;
    const row=document.createElement("div");
    row.className="parcel-card"+(selected===p.key?" selected":"");row.dataset.key=p.key;
    row.tabIndex=0;row.setAttribute("role","listitem");
    row.innerHTML='<div class="card-county">'+escapeHTML(p.county)+' County</div><h3 class="card-owner">'+escapeHTML(p.owner||"Owner unavailable")+'</h3><div class="card-id">'+escapeHTML(p.parcelId)+'</div><div class="card-metrics"><span><b>'+format(p.gross)+'</b>Gross ac</span><span><b>'+format(p.upland)+'</b>Upland ac</span><span><b class="'+(p.contiguous>=100?"good":"")+'">'+format(p.contiguous)+'</b>Contiguous ac</span></div>'+(p.checkUse?'<span class="flag">Review current use</span>':"");
    const star=document.createElement("button");star.className="star"+(saved.has(p.key)?" saved":"");star.textContent=saved.has(p.key)?"★":"☆";star.title=saved.has(p.key)?"Remove from shortlist":"Add to shortlist";star.setAttribute("aria-label",star.title+" "+p.parcelId);star.setAttribute("aria-pressed",String(saved.has(p.key)));
    star.addEventListener("click",e=>{e.stopPropagation();toggleSave(p.key);});
    row.append(star);
    row.addEventListener("click",()=>select(p.key,true,false));
    row.addEventListener("keydown",e=>{if(e.target===row&&(e.key==="Enter"||e.key===" ")){e.preventDefault();select(p.key,true,false);}});
    fragment.append(row);
  }
  $("results").replaceChildren(fragment);
  if(!visible.length){const e=document.createElement("div");e.className="empty";e.textContent="No matching parcels. Try changing the filters or resetting your search."; $("results").append(e);}
  $("results").scrollTop=scroll;
  $("result-count").textContent=visible.length.toLocaleString()+" of "+features.length+" parcels";
}
function paintMap(){
 const keep=new Set(visible.map(f=>f.properties.key));
 outlines.clearLayers().addData(fc(visible));
 for(const [name,l] of Object.entries(overlays)){l.clearLayers().addData(fc(data[name].features.filter(f=>keep.has(f.properties.key))));}
 chosen.clearLayers();
 if(selected&&keep.has(selected))chosen.addData(byKey.get(selected));
}
function applyFilters(fit=false){
 visible=filterFeatures();
 if(selected&&!visible.some(f=>f.properties.key===selected)){selected=null;hideDetail();}
 $("qualify").setAttribute("aria-pressed",String(min("contiguous")===100));
 $("shortlist").setAttribute("aria-pressed",String(shortlisted));
 $("unflagged").setAttribute("aria-pressed",String(hideFlagged));
 renderList();paintMap();if(selected)renderDetail(byKey.get(selected).properties);
 if(fit)fitVisible();
}
function fitVisible(){
  if(outlines.getLayers().length)map.fitBounds(outlines.getBounds(),{padding:[24,24],maxZoom:15});
}
function countyLink(p){
 if(p.county==="Citrus")return "https://www.citruspa.org/_Web/datalets/datalet.aspx?UseSearch=no&mode=profileall&pin="+encodeURIComponent(p.parcelId);
 if(p.county==="Pasco")return "https://search.pascopa.com/";
 return "https://propsearch.hernandopa-fl.us/";
}
function renderDetail(p){
 const d=$("detail");
 const stat=(value,label,main=false)=>'<div'+(main?' class="main-stat"':'')+'><strong>'+format(value)+'</strong><small>'+label+'</small></div>';
 const bar=(value,color)=>'<span style="width:'+Math.max(0,value/p.gross*100)+'%;background:'+color+'"></span>';
 const position=visible.findIndex(f=>f.properties.key===p.key);
 d.innerHTML='<div class="detail-nav"><button id="prev-parcel" class="button" '+(position<=0?'disabled':'')+'>Previous</button><span class="counter">'+(position+1)+' of '+visible.length+'</span><button id="next-parcel" class="button" '+(position>=visible.length-1?'disabled':'')+'>Next</button></div><div class="detail-header"><div><div class="card-county">'+escapeHTML(p.county)+' County · '+escapeHTML(p.parcelId)+'</div><h2>'+escapeHTML(p.owner||"Owner unavailable")+'</h2><p class="sub">'+escapeHTML(p.address||"No site address recorded")+'</p></div><button id="detail-close" class="detail-close" aria-label="Back to parcel results">Back</button></div><div class="acre-grid">'+stat(p.gross,"Gross acres")+stat(p.upland,"Potential upland",true)+stat(p.contiguous,"Largest contiguous",true)+stat(p.wet,"Mapped wetlands")+stat(p.water,"Surface water")+stat(p.percent,"Upland %")+'</div><div class="bar-wrap" aria-label="Parcel area breakdown">'+bar(p.upland,"#70bd7b")+bar(p.wet,"#4bd3dc")+bar(p.water,"#4688ea")+bar(p.unmapped,"#bca7f6")+'</div><div class="bar-label"><span>'+format(p.percent)+'% potential upland</span><span>'+Math.round(p.parts)+' upland component'+(p.parts===1?"":"s")+'</span></div>'+(p.checkUse?'<p class="flag">'+escapeHTML(p.checkUse)+'</p>':"")+'<p class="detail-note">Potential upland only. Not confirmed buildable. '+(p.built>0.01?format(p.built)+' ac mapped as urban / transportation / utilities; verify current use. ':'')+(p.nwiExtra>0.01?format(p.nwiExtra)+' ac additionally mapped by NWI. ':'')+'DOR use code '+escapeHTML(p.useCode||"unknown")+'.'+(p.unmapped>.01?' '+format(p.unmapped)+' ac unmapped.':'')+'</p><div class="detail-actions"><button id="detail-save" class="button primary">'+(saved.has(p.key)?"★ Shortlisted":"☆ Add to shortlist")+'</button><a class="button" href="'+escapeHTML(countyLink(p))+'" target="_blank" rel="noopener noreferrer">'+(p.county==="Citrus"?"County record":"County search")+'</a><button id="detail-copy" class="button">Copy '+(p.county==="Hernando"?"key":"ID")+'</button></div>';
 sidebar.classList.add("show-detail");d.hidden=false;$("map-hint").hidden=true;
 $("prev-parcel").onclick=()=>{if(position>0)select(visible[position-1].properties.key,true,false);};
 $("next-parcel").onclick=()=>{if(position<visible.length-1)select(visible[position+1].properties.key,true,false);};
 $("detail-close").onclick=()=>{const old=selected;selected=null;chosen.clearLayers();hideDetail();renderList();const row=[...$("results").children].find(e=>e.dataset.key===old);if(row)row.scrollIntoView({block:"nearest"});};
 $("detail-save").onclick=()=>toggleSave(p.key);
 $("detail-copy").onclick=async()=>{
   try{await navigator.clipboard.writeText(p.lookup||p.parcelId);$("detail-copy").textContent="Copied";}
   catch{const n=document.createElement("textarea");n.value=p.lookup||p.parcelId;d.append(n);n.select();try{document.execCommand("copy");$("detail-copy").textContent="Copied";}catch{}n.remove();}
 };
}
function select(key,zoom,scroll=true){
 const f=byKey.get(key);
 if(!f)return;
 selected=key;chosen.clearLayers().addData(f);renderList();renderDetail(f.properties);
 if(zoom&&chosen.getBounds().isValid()){
   map.fitBounds(chosen.getBounds(),{paddingTopLeft:[35,35],paddingBottomRight:[35,35],maxZoom:16});
 }
 if(scroll&&!sidebar.classList.contains("show-detail")){const row=[...$("results").children].find(e=>e.dataset.key===key);if(row)row.scrollIntoView({block:"nearest",behavior:"smooth"});}
}
let debounce;
for(const id of ["search","gross","contiguous"]){
 $(id).addEventListener("input",()=>{clearTimeout(debounce);debounce=setTimeout(()=>applyFilters(false),130);});
}
for(const id of ["county","sort"])$(id).addEventListener("change",()=>applyFilters(id==="county"));
$("qualify").onclick=()=>{$("contiguous").value=min("contiguous")===100?"0":"100";applyFilters(false);};
$("shortlist").onclick=()=>{shortlisted=!shortlisted;applyFilters(false);};
$("unflagged").onclick=()=>{hideFlagged=!hideFlagged;applyFilters(false);};
$("reset-btn").onclick=()=>{clearTimeout(debounce);$("search").value="";$("county").value="";$("sort").value="contiguous";$("gross").value="100";$("contiguous").value="0";shortlisted=false;hideFlagged=false;selected=null;hideDetail();applyFilters(true);};
$("fit-btn").onclick=fitVisible;
$("method-btn").onclick=()=>$("method-dialog").showModal();
$("close-method").onclick=()=>$("method-dialog").close();
function csvCell(v) {
 if(typeof v==="number")return String(v);
 let s=asText(v);
 if(/^[\s]*[=+\-@\t\r]/.test(s))s="'"+s; // neutralize spreadsheet formulas
 return '"'+s.replace(/"/g,'""')+'"';
}
$("export-btn").onclick=()=>{
 const cols=[["County","county"],["Parcel ID","parcelId"],["County lookup key","lookup"],["Owner","owner"],["Site address","address"],["Gross acres","gross"],["Mapped wetland acres","wet"],["Surface water acres","water"],["Potential upland acres","upland"],["Upland percentage","percent"],["Largest contiguous upland acres","contiguous"],["Upland components","parts"],["Unmapped acres","unmapped"],["Mapped developed/transport/utility acres","built"],["Review flag","checkUse"]];
 const rows=[cols.map(c=>csvCell(c[0])).join(",")];
 for(const f of features.filter(f=>saved.has(f.properties.key)).sort((a,b)=>b.properties.contiguous-a.properties.contiguous))rows.push(cols.map(c=>csvCell(f.properties[c[1]])).join(","));
 const url=URL.createObjectURL(new Blob(["\uFEFF"+rows.join("\r\n")+"\r\n"],{type:"text/csv;charset=utf-8"}));
 const a=document.createElement("a");a.href=url;a.download="fldp-parcel-shortlist.csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);
};
saveState();applyFilters(true);
window.addEventListener("resize",()=>map.invalidateSize({pan:false}));
 }
 if(!window.L){$("result-count").textContent="Mapping library unavailable";return;}
 if(window.PARCEL_SCREENING){try{init(validDataset(window.PARCEL_SCREENING));}catch(e){showLoader("Unable to load the bundled data: "+e.message);}}else showLoader();
})();
