import test from 'node:test';
import assert from 'node:assert/strict';
import {lv95ToWgs,wgsToLv95,decodePolyline,shortestGraphPath,routeDistance} from '../routing.mjs';
import {FIGURE_RADIUS_MM,SPIELFARBEN,safeDrawing,findDrawingAt,drawingGridSvg} from '../spiel.mjs';
import {layout} from '../core.mjs';
import {buildGameGrid} from '../grid.mjs';

test('LV95 ↔ WGS84 geodetic coordinate conversion is near metre scale',()=>{
  for(const [e,n] of [[2600000,1200000],[2693000,1231000],[2623000,1135000]]){
    const {lat,lon}=lv95ToWgs(e,n);const copy=wgsToLv95(lat,lon);
    assert.ok(Math.hypot(copy.e-e,copy.n-n)<12, `${e}/${n} round trip mismatch`);
  }
});
test('12 mm circle radius fixed regardless of scale',()=>{assert.equal(FIGURE_RADIUS_MM,6);});
test('exactly nine named colours are provided',()=>{assert.deepEqual(SPIELFARBEN.map(x=>x[0]),['gelb','gruen','rot','blau','hellblau','hellgruen','rosa','violett','orange']);});
test('Dijkstra follows the actual connected rail network, not an invented shortcut',()=>{
  const nodes=new Map([['a',{e:0,n:0}],['b',{e:100,n:0}],['c',{e:100,n:100}],['d',{e:0,n:100}]]);
  const graph=new Map([['a',[{to:'b',w:100}]],['b',[{to:'a',w:100},{to:'c',w:100}]],['c',[{to:'b',w:100},{to:'d',w:100}]],['d',[{to:'c',w:100}]]]);
  const path=shortestGraphPath({nodes,graph},'a','d');
  assert.equal(path.distance,300);assert.equal(path.points.length,4);
});
test('missing network returns null route instead of drawing a straight line',()=>{
  const nodes=new Map([['a',{e:0,n:0}],['z',{e:5,n:5}]]);
  const graph=new Map([['a',[]],['z',[]]]);
  assert.equal(shortestGraphPath({nodes,graph},'a','z'),null);
});
test('polyline6 decoder yields two coordinate points',()=>{
  const encode=(pts)=>{let out='',last=[0,0];for(const [lat,lon] of pts){const q=[Math.round(lat*1e6),Math.round(lon*1e6)];for(let j=0;j<2;j++){let n=q[j]-last[j];last[j]=q[j];n=n<0?~(n<<1):(n<<1);while(n>=32){out+=String.fromCharCode((32|(n&31))+63);n>>=5;}out+=String.fromCharCode(n+63);}}return out;};
  const pts=decodePolyline(encode([[47.23,8.65],[47.231,8.651]]));
  assert.equal(pts.length,2);assert.ok(routeDistance(pts)>90);
});
test('erasing any segment finds the entire route group; circles independent',()=>{
  const l=layout({paper:'A4',orientation:'quer',e:2693000,n:1231000,scale:25000,margin:5,dpi:300});
  const drawing={routes:[{id:'r1',mode:'auto',color:'rot',legs:[{points:[{e:2692900,n:1231100},{e:2693100,n:1231100}],distance:200}]}],circles:[{id:'c1',e:2693000,n:1230000}]};
  assert.deepEqual(findDrawingAt(l,drawing,2693000,1231100),{type:'route',index:0});
  assert.deepEqual(findDrawingAt(l,drawing,2693000,1230000),{type:'circle',index:0});
});
test('safeDrawing sanitises invalid paths in imports',()=>{
  const out=safeDrawing({routes:[{mode:'auto',color:'rot',legs:[{points:[{e:2693000,n:1231000},{e:2693100,n:1231100}]}]},{mode:'rocket',color:'rot',legs:[]}],circles:[{e:2693000,n:1231000}]});
  assert.equal(out.routes.length,1);assert.equal(out.circles.length,1);
});
test('SVG output contains real vector paths and a 6 mm circle',()=>{
  const l=layout({paper:'A4',orientation:'quer',e:2693000,n:1231000,scale:25000,margin:5,dpi:300});
  const grid=buildGameGrid(l,true,500);
  const out=drawingGridSvg(l,{routes:[{mode:'auto',color:'orange',legs:[{points:[{e:2693000,n:1231000},{e:2693500,n:1231000}],distance:500}]}],circles:[{e:2693000,n:1231000}]},grid);
  assert.match(out,/<circle /);assert.match(out,/r="6"/);assert.match(out,/<path /);assert.match(out,/AA|>A<|>1</);
});

test('rail station-to-station path is traced over returned OSM track geometry',async()=>{
  const {trackRoute,lv95ToWgs}=await import('../routing.mjs');
  const pts=[{e:2693000,n:1231000},{e:2693050,n:1231030},{e:2693100,n:1231000}];
  const geo=pts.map(p=>lv95ToWgs(p.e,p.n));
  const elements=[{type:'way',id:8,nodes:[101,102,103],geometry:geo},
    {type:'node',id:900,lat:geo[0].lat,lon:geo[0].lon,tags:{railway:'station',name:'Startbahnhof'}},
    {type:'node',id:901,lat:geo[2].lat,lon:geo[2].lon,tags:{railway:'station',name:'Zielbahnhof'}}];
  const old=globalThis.fetch;
  try{
    globalThis.fetch=async(url)=>{assert.match(url,/overpass-api/);return {ok:true,json:async()=>({elements})};};
    const got=await trackRoute(pts[0],pts[2],'rail');
    assert.equal(got.points.length,3);assert.equal(got.snappedStops[0],'Startbahnhof');
    assert.ok(got.distance>100&&got.distance<200);
  }finally{globalThis.fetch=old;}
});
test('boat without connected OSM ferry route refuses to invent a straight line',async()=>{
  const {trackRoute}=await import('../routing.mjs');
  const old=globalThis.fetch;
  try{
    globalThis.fetch=async()=>({ok:true,json:async()=>({elements:[]})});
    await assert.rejects(trackRoute({e:2693000,n:1231000},{e:2693300,n:1231000},'boat'),/Keine kartierten/);
  }finally{globalThis.fetch=old;}
});
