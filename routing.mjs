/** Routing for map-game drawings. All geometry is real OSM network geometry.
 *  Auto/walk: Valhalla network router; rail/ferry: on-demand Overpass OSM graph.
 *  No straight-line fallbacks: routes are only returned if a connected path exists.
 */

const VALHALLA='https://valhalla1.openstreetmap.de/route';
const OVERPASS='https://overpass-api.de/api/interpreter';

export function lv95ToWgs(e,n){
  const y=(e-2600000)/1e6,x=(n-1200000)/1e6;
  const lat=(16.9023892+3.238272*x-.270978*y*y-.002528*x*x-.0447*y*y*x-.014*x*x*x)*100/36;
  const lon=(2.6779094+4.728982*y+.791484*y*x+.1306*y*x*x-.0436*y*y*y)*100/36;
  return {lat,lon};
}
export function wgsToLv95(lat,lon){
  const a=(lat*3600-169028.66)/10000,b=(lon*3600-26782.5)/10000;
  const e=2600072.37+211455.93*b-10938.51*b*a-0.36*b*a*a-44.54*b*b*b;
  const n=1200147.07+308807.95*a+3745.25*b*b+76.63*a*a-194.56*b*b*a+119.79*a*a*a;
  return {e,n};
}
export function decodePolyline(encoded,precision=6){
  let lat=0,lon=0,index=0;const points=[],factor=10**precision;
  while(index<encoded.length){
    let value=0,shift=0,byte;
    do{if(index>=encoded.length)throw new Error('Ungültige Routengeometrie.');byte=encoded.charCodeAt(index++)-63;value|=(byte&31)<<shift;shift+=5;}while(byte>=32);
    lat+=(value&1)?~(value>>1):(value>>1);
    value=0;shift=0;
    do{if(index>=encoded.length)throw new Error('Ungültige Routengeometrie.');byte=encoded.charCodeAt(index++)-63;value|=(byte&31)<<shift;shift+=5;}while(byte>=32);
    lon+=(value&1)?~(value>>1):(value>>1);
    points.push(wgsToLv95(lat/factor,lon/factor));
  }
  return points;
}
export function distanceMeters(a,b){return Math.hypot(a.e-b.e,a.n-b.n);}
export function routeDistance(points){let sum=0;for(let i=1;i<points.length;i++)sum+=distanceMeters(points[i-1],points[i]);return sum;}

export async function roadRoute(start,end,mode,{signal}={}){
  if(!['auto','pedestrian'].includes(mode))throw new Error('Ungültiges Verkehrsprofil.');
  const a=lv95ToWgs(start.e,start.n),b=lv95ToWgs(end.e,end.n);
  const request={
    locations:[a,b],costing:mode,units:'kilometers',
    costing_options:{[mode]:{shortest:true, ...(mode==='pedestrian'?{max_hiking_difficulty:6}:{})}},
    directions_options:{units:'kilometers',language:'de-DE'}
  };
  const url=VALHALLA+'?json='+encodeURIComponent(JSON.stringify(request));
  const response=await fetch(url,{signal,headers:{'X-Client-Id':'schweizer-kartengenerator-github-pages'}});
  if(!response.ok)throw new Error(`Routing-Dienst nicht erreichbar (HTTP ${response.status}).`);
  const json=await response.json();
  if(json.error||json.trip?.status!==0&&json.trip?.status!=null)throw new Error(json.error||json.trip?.status_message||'Keine zulässige Verbindung gefunden.');
  const legs=json.trip?.legs||[];
  const coords=legs.flatMap((leg,i)=>{
    const pts=decodePolyline(leg.shape||'',6);return i>0?pts.slice(1):pts;
  });
  if(coords.length<2)throw new Error('Keine zusammenhängende Route auf dem Wegenetz gefunden.');
  const limit=mode==='auto'?450:550;
  if(distanceMeters(start,coords[0])>limit||distanceMeters(end,coords.at(-1))>limit)
    throw new Error('Angeklickter Punkt liegt zu weit vom zugelassenen Verkehrsweg entfernt. Bitte näher am Weg klicken.');
  return {points:coords,distance:routeDistance(coords),source:'OSM / Valhalla'};
}

function boundsFor(a,b){
  const aa=lv95ToWgs(a.e,a.n),bb=lv95ToWgs(b.e,b.n);
  const margin=.035; // several kilometres: network paths may deviate from direct line
  return {south:Math.min(aa.lat,bb.lat)-margin,north:Math.max(aa.lat,bb.lat)+margin,
    west:Math.min(aa.lon,bb.lon)-margin,east:Math.max(aa.lon,bb.lon)+margin};
}
function bbox(b){return [b.south,b.west,b.north,b.east].map(x=>x.toFixed(6)).join(',');}
function overpassQuery(mode,b){
  const rect=bbox(b);
  if(mode==='rail')return `[out:json][timeout:45];(way["railway"~"^(rail|narrow_gauge|light_rail)$"]["service"!~"^(yard|siding|spur)$"](${rect});node["railway"~"^(station|halt|stop)$"](${rect}););out body geom;`;
  if(mode==='boat')return `[out:json][timeout:45];rel["route"="ferry"](${rect})->.ferries;(.ferries;way(r.ferries);way["route"="ferry"](${rect});way["ferry"="yes"](${rect});node["amenity"="ferry_terminal"](${rect}););out body geom;`;
  throw new Error('Unbekanntes Netzprofil.');
}
async function networkData(mode,a,b,{signal}={}){
  const bb=boundsFor(a,b);
  const query=overpassQuery(mode,bb);
  const response=await fetch(OVERPASS,{method:'POST',body:new URLSearchParams({data:query}),signal});
  if(!response.ok)throw new Error(`OSM-Streckennetz konnte nicht geladen werden (HTTP ${response.status}).`);
  const data=await response.json();
  if(data.remark)throw new Error(`OSM-Netzabfrage: ${data.remark}`);
  return {elements:data.elements||[],bounds:bb};
}
function makeNetwork(elements){
  const nodes=new Map(),graph=new Map(),stations=[];
  const addNode=(id,pt)=>{if(!nodes.has(id))nodes.set(id,pt);if(!graph.has(id))graph.set(id,[]);};
  const connect=(a,b)=>{
    if(a===b)return;
    const pa=nodes.get(a),pb=nodes.get(b);
    if(!pa||!pb)return;
    const w=distanceMeters(pa,pb);
    if(w<.001||w>50000)return;
    graph.get(a).push({to:b,w});graph.get(b).push({to:a,w});
  };
  for(const obj of elements){
    if(obj.type==='node'){
      if(obj.tags?.railway&&/^(station|halt|stop)$/.test(obj.tags.railway)||obj.tags?.amenity==='ferry_terminal'){
        stations.push({id:String(obj.id),point:wgsToLv95(obj.lat,obj.lon),name:obj.tags?.name||''});
      }
      continue;
    }
    if(obj.type!=='way'||!Array.isArray(obj.nodes)||!Array.isArray(obj.geometry))continue;
    const count=Math.min(obj.nodes.length,obj.geometry.length);
    for(let i=0;i<count;i++){
      const geo=obj.geometry[i];if(!Number.isFinite(geo.lat)||!Number.isFinite(geo.lon))continue;
      addNode(String(obj.nodes[i]),wgsToLv95(geo.lat,geo.lon));
    }
    for(let i=1;i<count;i++)connect(String(obj.nodes[i-1]),String(obj.nodes[i]));
  }
  return {nodes,graph,stations};
}
function nearestNode(network,p){
  let best=null,d=Infinity;
  for(const [id,pt] of network.nodes){const dist=distanceMeters(pt,p);if(dist<d){d=dist;best=id;}}
  return {id:best,distance:d};
}
function closestStation(stations,point){
  let best=null,d=Infinity;
  for(const st of stations){const dist=distanceMeters(st.point,point);if(dist<d){d=dist;best=st;}}
  return {station:best,distance:d};
}
class MinHeap{
  constructor(){this.items=[];}
  push(value,cost){const a=this.items;a.push({value,cost});let i=a.length-1;while(i){const p=Math.floor((i-1)/2);if(a[p].cost<=cost)break;a[i]=a[p];i=p;}a[i]={value,cost};}
  pop(){const a=this.items;if(!a.length)return null;const head=a[0],last=a.pop();if(a.length){let i=0;while(2*i+1<a.length){let j=2*i+1;if(j+1<a.length&&a[j+1].cost<a[j].cost)j++;if(a[j].cost>=last.cost)break;a[i]=a[j];i=j;}a[i]=last;}return head;}
  get length(){return this.items.length;}
}
export function shortestGraphPath(net,startId,endId){
  if(!net.nodes.has(startId)||!net.nodes.has(endId))return null;
  const dist=new Map([[startId,0]]),prev=new Map(),heap=new MinHeap();
  heap.push(startId,0);
  while(heap.length){const item=heap.pop();if(item.cost!==dist.get(item.value))continue;if(item.value===endId)break;
    for(const edge of net.graph.get(item.value)||[]){const cand=item.cost+edge.w;if(cand<(dist.get(edge.to)??Infinity)){dist.set(edge.to,cand);prev.set(edge.to,item.value);heap.push(edge.to,cand);}}
  }
  if(!dist.has(endId))return null;
  const ids=[],seen=new Set();let at=endId;
  while(at!=null&&!seen.has(at)){ids.push(at);seen.add(at);if(at===startId)break;at=prev.get(at);}
  if(ids.at(-1)!==startId)return null;
  return {points:ids.reverse().map(id=>net.nodes.get(id)),distance:dist.get(endId)};
}
export async function trackRoute(start,end,mode,{signal}={}){
  if(!['rail','boat'].includes(mode))throw new Error('Unbekanntes Verkehrsprofil.');
  const {elements}=await networkData(mode,start,end,{signal});
  const network=makeNetwork(elements);
  if(network.nodes.size<2)throw new Error('Keine kartierten Bahn- bzw. Schiffsstrecken in diesem Gebiet gefunden.');
  const s1=closestStation(network.stations,start),s2=closestStation(network.stations,end);
  const radius=mode==='rail'?850:600;
  if(!s1.station||!s2.station||s1.distance>radius||s2.distance>radius)
    throw new Error(mode==='rail'?'Bitte Start und Ziel in Bahnhofsnähe anklicken.':'Bitte Start und Ziel an einer kartierten Schiffsanlegestelle anklicken.');
  const from=nearestNode(network,s1.station.point),to=nearestNode(network,s2.station.point);
  const maxSnap=mode==='rail'?550:900;
  if(from.distance>maxSnap||to.distance>maxSnap)
    throw new Error('Haltestelle ist nicht zuverlässig mit dem kartierten Streckennetz verbunden.');
  const path=shortestGraphPath(network,from.id,to.id);
  if(!path||path.points.length<2)throw new Error('Zwischen den Haltestellen wurde keine zusammenhängende kartierte Strecke gefunden. Keine Ersatz-Gerade gezeichnet.');
  return {...path,source:mode==='rail'?'OSM-Gleise / Overpass':'OSM-Fährlinien / Overpass',
    snappedStops:[s1.station.name||'Station',s2.station.name||'Station']};
}
export async function calculateRoute(start,end,mode,options={}){
  if(mode==='auto'||mode==='pedestrian')return roadRoute(start,end,mode,options);
  return trackRoute(start,end,mode,options);
}
