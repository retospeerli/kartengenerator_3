import test from 'node:test';
import assert from 'node:assert/strict';
import {colourizeBlock} from '../rasterexport.mjs';
import {distanceToRect,toneFallbackRGB,toneFallbackImageData} from '../foreignimage.mjs';

test('SWISSIMAGE source buffer remains untouched when no Gebietsmaske is active',()=>{
  const original={id:'original-COG',pixels:new Uint8Array([15,139,61,255,249,247,245,255])};
  const before=Array.from(original.pixels);
  const result=colourizeBlock(original,2,1,null,{}, {},0,0,'luftbild');
  assert.strictEqual(result,original);
  assert.deepEqual(Array.from(original.pixels),before);
});

test('distance is 0 within original source, and grows into foreign pixels in metres',()=>{
  const rectangle={minE:2600000,maxE:2601000,minN:1200000,maxN:1201000};
  assert.equal(distanceToRect(2600500,1200500,rectangle),0);
  assert.equal(distanceToRect(2601500,1200500,rectangle),500);
  assert.equal(distanceToRect(2602000,1200500,rectangle),1000);
});

test('fallback tone is grey; snow bright spots are attenuated, middle values brighter',()=>{
  const snow=toneFallbackRGB(253,249,249,0);
  assert.ok(snow[0]<250);
  assert.equal(snow[0],snow[1]);assert.equal(snow[1],snow[2]);
  const stone=toneFallbackRGB(95,97,99,500);
  assert.ok(stone[0]>95);
});

test('3 stages in FOREIGN fallback and no modification to alpha channel',()=>{
  const data=new Uint8ClampedArray([250,248,246,255, 250,248,246,255, 250,248,246,0]);
  const original=Array.from(data);
  const image={width:3,height:1,data};
  const footprint={minE:-100,maxE:0,minN:-100,maxN:100};
  toneFallbackImageData(image,{minE:0,maxE:1000,minN:-100,maxN:100},[footprint]);
  assert.ok(data[0]<data[4], 'the snowy seam must be softer than distant foreign snow');
  assert.equal(data[7],255);
  assert.equal(data[11],0);
  assert.deepEqual(Array.from(data.slice(8,11)),original.slice(8,11),'transparent pixels are untouched');
});

test('border tone option is in the geographic region menu, while colour selection is preserved',async()=>{
  const {readFileSync}=await import('node:fs');
  const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  const app=readFileSync(new URL('../app.js',import.meta.url),'utf8');
  assert.match(html,/<input id="outsideSeamSoften"[^>]*>/);
  assert.ok(html.indexOf('id="outsideSeamSoften"')<html.indexOf('id="allowMissingOrthoArea"'));
  assert.match(app,/else if\(selectedRegion&&mode==='luftbild'\)\{/);
  assert.match(app,/if\(mode==='grau'\|\|selectedRegion\)/);
});
