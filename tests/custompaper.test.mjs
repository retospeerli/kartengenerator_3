import test from 'node:test';
import assert from 'node:assert/strict';
import {dimensions,layout,toPaper} from '../core.mjs';
import {cartographyForScale} from '../cartography.mjs';
import {svgForContours} from '../contours.mjs';
import {printPixels} from '../printdata.mjs';
import {ContourBookletPdf} from '../contourbook.mjs';
const config={source:'karte',paper:'Benutzerdefiniert',orientation:'quer',customWidth:800,customHeight:1200,scale:25000,margin:5,dpi:300,e:2693000,n:1231000};
test('DIN A5–A0 behalten Hoch-/Querformat ohne Änderungen',()=>{
  assert.deepEqual(dimensions('A5','hoch'),[148,210]);
  assert.deepEqual(dimensions('A0','quer'),[1189,841]);
});
test('Benutzerdefinierte Breite × Höhe sind exakt und unabhängig von DIN-Orientierung',()=>{
  assert.deepEqual(dimensions('Benutzerdefiniert','quer',800,1200),[800,1200]);
  assert.deepEqual(dimensions('Benutzerdefiniert','hoch',800,1200),[800,1200]);
  const l=layout(config);
  assert.deepEqual([l.w,l.h,l.innerW,l.innerH],[800,1200,790,1190]);
  assert.deepEqual([l.groundW,l.groundH],[19750,29750]);
  assert.deepEqual(toPaper(l,l.b.minE,l.b.maxN),[5,5]);
  assert.deepEqual(toPaper(l,l.b.maxE,l.b.minN),[795,1195]);
});
test('Beliebige Dezimalmasse für exakte Druckgeometrie',()=>{
  const l=layout({...config,customWidth:760.5,customHeight:540.25,margin:10});
  assert.equal(l.w,760.5);assert.equal(l.h,540.25);
  assert.equal(l.innerW,740.5);assert.equal(l.innerH,520.25);
});
test('Unzulässige Papierformate und ungültige Eingaben werden abgewiesen',()=>{
  for(const [w,h] of [[0,300],[400,NaN],[19,200],[5001,200]]){
    assert.throws(()=>dimensions('Benutzerdefiniert','quer',w,h),/Benutzerdefiniertes Format/);
  }
  assert.throws(()=>dimensions('A6'),/Ungültiges Papierformat/);
  assert.throws(()=>layout({...config,margin:410}),/Ungültiger Seitenrand/);
});
test('swisstopo-Kartenserie bleibt unabhängig vom Blattformat massstabsgerecht',()=>{
  for(const scale of [10000,25000,50000,100000,200000,500000,1000000]){
    assert.equal(cartographyForScale(scale).scale,scale);
    assert.equal(layout({...config,scale}).scale,scale);
  }
  const custom=cartographyForScale(40000),din=cartographyForScale(40000);
  assert.deepEqual(custom,din);
  assert.equal(custom.scale,50000);
});
test('SVG erhält die benutzerdefinierte physische Millimetergrösse',()=>{
  const l=layout(config);
  const svg=svgForContours({levels:[{height:500,paths:[[[l.b.minE+50,l.b.minN+50],[l.b.minE+100,l.b.minN+120]]]}]},l,{stroke:.16});
  assert.match(svg,/width="800mm"/);
  assert.match(svg,/height="1200mm"/);
});
test('Rasterdruckpixel folgen frei gewählter Blattgrösse',()=>{
  const l=layout(config),pixels=printPixels(l);
  assert.equal(pixels.width,Math.round(790/25.4*300));
  assert.equal(pixels.height,Math.round(1190/25.4*300));
});
test('PDF-Stufenbuch verwendet physische Blattgrösse auch bei frei gewähltem Format',async()=>{
  const l=layout(config),b=l.b,chunks=[];
  const sink={async write(x){chunks.push(Buffer.from(x));},async close(){},async abort(){}};
  const result={levels:[{height:500,paths:[[[b.minE+100,b.minN+100],[b.minE+1000,b.minN+1500]]]}]};
  const meta=await new ContourBookletPdf(sink,l,result).create();
  const pdf=Buffer.concat(chunks).toString('latin1');
  assert.equal(meta.pages,2);
  assert.match(pdf,/\/Count 2/);
  const m=pdf.match(/\/MediaBox \[0 0 ([0-9.]+) ([0-9.]+)\]/);
  assert.ok(m);
  assert.ok(Math.abs(Number(m[1])*25.4/72-800)<.01);
  assert.ok(Math.abs(Number(m[2])*25.4/72-1200)<.01);
});
