import test from 'node:test';
import assert from 'node:assert/strict';
import {validateSmudges,smudgeForeignPixels} from '../verwisch.mjs';

const rect={minE:2600000,maxE:2601000,minN:1200000,maxN:1201000};
const gray=(v)=>new Uint8ClampedArray([v,v,v,255]);
const concat=(...a)=>new Uint8ClampedArray(a.flatMap(v=>[...v]));

test('without brush points no map pixel changes, and same input returned',()=>{
 const raw=concat(gray(20),gray(150));
 assert.strictEqual(smudgeForeignPixels(raw,2,1,new Uint8Array([0,0]),new Uint8Array([0,0]),rect,[]),raw);
});

test('the foreign brush cannot change the chosen coloured polygon or any Swiss grey pixel',()=>{
 // A = selected color, B = Swiss gray, C = foreign, with a strong seam.
 const raw=concat([24,185,43,255],gray(90),gray(10),gray(230),gray(230));
 const selected=new Uint8Array([255,0,0,0,0]);
 const national=new Uint8Array([255,255,0,0,0]);
 const strokes=[{id:'one',diameter:2000,strength:1,points:[{e:2600600,n:1200500}]}];
 const out=smudgeForeignPixels(raw,5,1,selected,national,rect,strokes);
 assert.deepEqual([...out.slice(0,4)],[24,185,43,255]);
 assert.deepEqual([...out.slice(4,8)],[90,90,90,255]);
 assert.ok(out[8]>10,'very dark foreign seam becomes less dark');
 assert.equal(out[8],out[9]);assert.equal(out[9],out[10]);
 assert.deepEqual([...raw.slice(0,8)],[24,185,43,255,90,90,90,255], 'original input buffer remains untouched');
});

test('brush selection outside image has no effect',()=>{
 const raw=concat(gray(25),gray(245));
 const strokes=[{id:'faraway',diameter:350,strength:1,points:[{e:2700000,n:1300000}]}];
 assert.strictEqual(smudgeForeignPixels(raw,2,1,new Uint8Array(2),new Uint8Array(2),rect,strokes),raw);
});

test('LV95 brush import preserves valid strokes, rejects invalid values, caps data',()=>{
 const got=validateSmudges([{id:'a',diameter:350,strength:.75,points:[{e:2700000,n:1200000}]},
 {id:'invalid',diameter:999999,strength:1,points:[{e:2700000,n:1200000}]}]);
 assert.equal(got.length,1);assert.equal(got[0].points[0].e,2700000);
 assert.deepEqual(validateSmudges(null),[]);
});

test('UI only offers brush in the explicit area-highlighting panel',async()=>{
 const {readFileSync}=await import('node:fs');
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 const app=readFileSync(new URL('../app.js',import.meta.url),'utf8');
 assert.ok(html.indexOf('id="smudgeArea"')>html.indexOf('id="regionSection"'));
 assert.ok(html.indexOf('id="smudgeArea"')<html.indexOf('id="contourSettings"'));
 assert.match(html,/id="smudgeArea"[^>]*hidden/);
 assert.match(app,/const enabled=mode==='luftbild'&&Boolean\(selectedRegion\?\.geometry\)/);
 assert.match(app,/foreignPreviewMask\(sw,sh,selectedRegion,selectedRegion.swissLandGeometry/);
});

test('blur over a block boundary matches a continuous image if halo is included',()=>{
 const w=160,h=40,split=80,halo=40;
 const area={minE:2600000,maxE:2601600,minN:1200000,maxN:1200400};
 const raw=new Uint8ClampedArray(w*h*4);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)raw.set(gray(x<split?40:220),(y*w+x)*4);
 const strokes=[{diameter:1000,strength:1,softness:.6,points:[{e:2600800,n:1200200},{e:2600850,n:1200200}]}];
 const all=smudgeForeignPixels(raw,w,h,new Uint8Array(w*h),new Uint8Array(w*h),area,strokes);
 assert.ok(all[(20*w+79)*4]>40);
 for(const [a,b] of [[0,split],[split,w]]){
  const lo=Math.max(a-halo,0),hi=Math.min(b+halo,w),pw=hi-lo;
  const patch=new Uint8ClampedArray(pw*h*4);
  for(let y=0;y<h;y++)patch.set(raw.subarray((y*w+lo)*4,(y*w+hi)*4),y*pw*4);
  const pv=smudgeForeignPixels(patch,pw,h,new Uint8Array(pw*h),new Uint8Array(pw*h),
    {...area,minE:area.minE+lo*10,maxE:area.minE+hi*10},strokes);
  for(let y=0;y<h;y++)
    assert.deepEqual(pv.subarray((y*pw+a-lo)*4,(y*pw+b-lo)*4),all.subarray((y*w+a)*4,(y*w+b)*4));
 }
});

test('preview calls the plain zone renderer without smudges; red overlay is display-only',async()=>{
 const {readFileSync}=await import('node:fs');
 const app=readFileSync(new URL('../app.js',import.meta.url),'utf8');
 const css=readFileSync(new URL('../style.css',import.meta.url),'utf8');
 assert.match(app,/renderAerialZones\(raw,sw,sh,selectedRegion,selectedRegion\.swissLandGeometry,l,\{width:sw,height:sh\}\)/);
 assert.match(app,/smudgeCtx\.globalCompositeOperation='destination-in'/);
 assert.match(css,/#smudgeOverlay\{[^}]*pointer-events:none;opacity:\.35/);
 assert.match(app,/renderAerialZones\(padded,padded\.width,padded\.height,[^;]*exportSmudges\)/);
 const exp=readFileSync(new URL('../rasterexport.mjs',import.meta.url),'utf8');
 assert.match(exp,/colourizeBlock\(raw,bw,bh,region,l,total,bx,by,mode,smudges\)/);
});
