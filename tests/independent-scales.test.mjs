import test from 'node:test';
import assert from 'node:assert/strict';
import {layout, tilePlan, tileUrl, toPaper} from '../core.mjs';
import {cartographyForScale, cartographyDescription, OFFICIAL_MAP_SERIES} from '../cartography.mjs';
import {choosePrintProduct, discoverPrintAssets} from '../printdata.mjs';
import {wmsGetMapUrl} from '../mapservice.mjs';

const start={paper:'A4',orientation:'quer',margin:5,dpi:508,e:2693000,n:1231000,scale:5000,source:'karte'};

test('LK25 bei real 1:5000: gleiche Geometrie und Abstand unabhängig von Layout',()=>{
  const l=layout({...start,mapStyle:'25000'});
  assert.equal(l.scale,5000);
  assert.equal(l.groundW,1435);
  assert.equal(l.groundH,1000);
  const [px]=toPaper(l,l.b.minE+50,l.n);
  assert.equal(px-l.margin,10); // 50m ground = 10mm print at 1:5000
  const other=layout({...start,mapStyle:'50000'});
  assert.deepEqual(other.b,l.b);
  assert.deepEqual([other.w,other.h],[l.w,l.h]);
});
test('fixe Layoutwahl LK25 bei real 1:5000 wird in Preview, WMS und COG identisch verwendet',()=>{
  const style=cartographyForScale(5000,'25000');
  const l=layout({...start,mapStyle:'25000'});
  assert.equal(style.scale,25000);
  assert.equal(style.printScale,5000);
  assert.equal(style.enlargement,5);
  assert.equal(style.exact,false);
  assert.match(cartographyDescription(style),/500 %/);
  assert.equal(tilePlan({...start,mapStyle:'25000'}).style.wmts,style.wmts);
  assert.match(tileUrl('karte',18,22,33,5000,'25000'),/pk25\.noscale/);
  assert.equal(choosePrintProduct(l.scale,'karte',l.mapStyle).collection,style.collection);
  const url=new URL(wmsGetMapUrl(style.wmts,l.b,1000,1000));
  assert.equal(url.searchParams.get('LAYERS'),style.wmts);
});
test('anderes Design LK50 bei unverändertem Druckmassstab 1:5000',()=>{
  const a=cartographyForScale(5000,25000),b=cartographyForScale(5000,50000);
  assert.equal(a.printScale,b.printScale);
  assert.notEqual(a.wmts,b.wmts);
  assert.equal(b.enlargement,10);
  assert.equal(choosePrintProduct(5000,'grau',50000).scale,50000);
});
test('jede offiziell hinterlegte Kartenserie kann unabhängig vom Druckmassstab gewählt werden',()=>{
 for(const series of OFFICIAL_MAP_SERIES){
   const choice=cartographyForScale(5000,String(series.scale));
   assert.equal(choice.scale,series.scale);
   assert.equal(choice.printScale,5000);
   assert.equal(choosePrintProduct(5000,'karte',String(series.scale)).collection,series.collection);
 }
});
test('Automatik als bisherige V3.2-Option weiter vorhanden',()=>{
 for(const scale of [10000,25000,40000,50000,100000,200000,500000,1000000]){
   assert.deepEqual(cartographyForScale(scale,'auto'),cartographyForScale(scale));
 }
});
test('Luftbilder und Höhenlinien werden durch Layout-Wahl nicht beeinflusst',()=>{
 const a=layout({...start,source:'luftbild',mapStyle:25000});
 const b=layout({...start,source:'luftbild',mapStyle:50000});
 assert.deepEqual(a.b,b.b);
 assert.equal(choosePrintProduct(5000,'luftbild',25000).collection,choosePrintProduct(5000,'luftbild',50000).collection);
 assert.equal(tileUrl('luftbild',18,10,12,5000,25000),tileUrl('luftbild',18,10,12,5000,50000));
});
test('ungültiges Layout oder unrealistischer Druckmassstab wird abgewiesen',()=>{
 assert.throws(()=>cartographyForScale(5000,'12345'),/Unbekanntes/);
 assert.throws(()=>cartographyForScale(0,25000),/Druckmassstab/);
 assert.throws(()=>cartographyForScale(3000000,25000),/Druckmassstab/);
});
test('Originaldaten-Discovery fragt LK25 ab, auch wenn Druckmassstab 1:5000 ist',async()=>{
  const orig=globalThis.fetch;
  const requests=[];
  globalThis.fetch=async u=>{
    requests.push(String(u));
    return {ok:true,json:async()=>({features:[{id:'sheet',assets:{raster:{href:'https://data.geo.admin.ch/smrx-25-2026-2056-krel-1.25.tif'}}}],links:[]})};
  };
  try{
    const l=layout({...start,mapStyle:'25000'});
    const r=await discoverPrintAssets(l.b,{mode:'karte',scale:l.scale,mapStyle:l.mapStyle});
    assert.equal(r.product.scale,25000);
    assert.equal(r.assets.length,1);
    assert.match(requests[0],/pk25\.noscale/);
  }finally{globalThis.fetch=orig;}
});
