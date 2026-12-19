import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {normalizeGeometry} from '../regions.mjs';
import {renderAerialZones,foreignPreviewMask} from '../luftbildzonen.mjs';
let native;try{native=createRequire(import.meta.url)('@napi-rs/canvas');}catch{}
test('actual Canvas masks: sharp boundary, masked preview and export, block agreement',{skip:!native},()=>{
 const oldDoc=globalThis.document,oldPath=globalThis.Path2D;
 globalThis.document={createElement:()=>native.createCanvas(1,1)};
 globalThis.Path2D=native.Path2D;
 try{
  const e=2600000,n=1200000,w=160,h=80;
  const l={b:{minE:e,maxN:n+800},groundW:1600,groundH:800},total={width:w,height:h};
  const shape=(x0,x1,y0,y1)=>normalizeGeometry({type:'Polygon',coordinates:[[[e+x0,n+y0],[e+x1,n+y0],[e+x1,n+y1],[e+x0,n+y1],[e+x0,n+y0]]]});
  const region={geometry:shape(0,400,0,800)},land=shape(0,800,0,800);
  const raw=native.createCanvas(w,h),ctx=raw.getContext('2d');
  ctx.fillStyle='#359630';ctx.fillRect(0,0,w,h);
  const full=renderAerialZones(raw,w,h,region,land,l,total);
  const px=(c,x,y)=>Array.from(c.getContext('2d').getImageData(x,y,1,1).data);
  assert.deepEqual(px(full,5,40),px(raw,5,40));
  const swiss=px(full,79,40),foreign=px(full,80,40);
  assert.ok(foreign[0]>swiss[0]+25);
  for(let i=80;i<w;i++)assert.deepEqual(px(full,i,40),foreign);
  const mask=foreignPreviewMask(w,h,region,land,l,total);
  for(let i=0;i<w;i++)assert.equal(px(mask,i,40)[3],i<80?0:255);
  for(let x=0;x<w;x+=40){
   const part=native.createCanvas(40,h);part.getContext('2d').drawImage(raw,x,0,40,h,0,0,40,h);
   const res=renderAerialZones(part,40,h,region,land,l,total,x,0);
   assert.deepEqual(Array.from(res.getContext('2d').getImageData(0,0,40,h).data),Array.from(full.getContext('2d').getImageData(x,0,40,h).data));
  }
 }finally{globalThis.document=oldDoc;globalThis.Path2D=oldPath}
});
