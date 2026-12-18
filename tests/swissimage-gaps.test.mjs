import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createOriginalRasterPdf} from '../rasterexport.mjs';

const bbox={minE:2800000,maxE:2802000,minN:1200000,maxN:1202000};
const layout={
 w:100,h:100,innerW:100,innerH:100,margin:0,scale:20000,dpi:300,
 groundW:2000,groundH:2000,b:bbox,mapStyle:'auto'
};
function mockCanvas(){
 return {width:0,height:0,getContext(){
   let drawn=false;
   return {
     imageSmoothingEnabled:true,imageSmoothingQuality:'high',
     createImageData(w,h){return {data:new Uint8ClampedArray(w*h*4)};},
     putImageData(){},drawImage(){drawn=true;},fillRect(){},set fillStyle(v){},
     getImageData(x,y,w,h){
       const data=new Uint8ClampedArray(w*h*4);
       if(drawn)for(let i=3;i<data.length;i+=4)data[i]=255;
       return {data};
     }
   };
 }};
}
function installMocks(){
 const oldDoc=globalThis.document,oldGeo=globalThis.GeoTIFF,oldFetch=globalThis.fetch;
 globalThis.document={createElement(name){assert.equal(name,'canvas');return mockCanvas();}};
 const ortho='https://data.geo.admin.ch/test/swissimage_2025_2801-1201_0.25_2056.tif';
 globalThis.fetch=async()=>({ok:true,json:async()=>({
  features:[{id:'test',assets:{ortho:{href:ortho}}}],links:[]
 })});
 const image={getBoundingBox:()=>[2801000,1201000,2802000,1202000],
   getWidth:()=>1000,getHeight:()=>1000,
   readRGB:async({width,height})=>{
     const a=new Uint8Array(width*height*4);
     for(let i=0;i<a.length;i+=4){a[i]=110;a[i+1]=130;a[i+2]=160;a[i+3]=255;}
     return a;
   }
 };
 globalThis.GeoTIFF={fromUrl:async()=>({getImage:async()=>image,getImageCount:async()=>1,close(){}})};
 return ()=>{globalThis.document=oldDoc;globalThis.GeoTIFF=oldGeo;globalThis.fetch=oldFetch;};
}
function fakeStream(){
 const record={images:[],labels:[]};
 return {
  ...record,
  async imageCanvas(canvas,rect){record.images.push({rect,w:canvas.width,h:canvas.height});},
  async drawTextMm(t,x,y,opts){record.labels.push(t);}
 };
}

test('strict original mode still fails on first uncovered A0 source block',async()=>{
 const restore=installMocks();
 try{
  const stream=fakeStream();
  await assert.rejects(
   createOriginalRasterPdf(layout,'luftbild',null,[],{streamPdf:stream}),
   /SWISSIMAGE-Originaldaten fehlen bei LV95/);
  assert.equal(stream.images.length,0);
 }finally{restore();}
});

test('explicit gap allowance skips empty blocks, retains source geometry and warns in PDF',async()=>{
 const restore=installMocks();
 try{
  const stream=fakeStream();
  const r=await createOriginalRasterPdf(layout,'luftbild',null,[],{
    streamPdf:stream,allowMissingOrtho:true
  });
  assert.equal(r.blocks,9);
  assert.ok(r.gapBlocks>0);
  assert.ok(stream.images.length>0);
  assert.ok(stream.images.length<r.blocks);
  assert.ok(stream.labels.some(s=>s.includes('Weisse Flaechen')));
 }finally{restore();}
});

test('gap allowance never applies to Swiss Map Raster mode',async()=>{
 // The option is guarded in code by mode==='luftbild'.
 const source=await import('node:fs/promises');
 const text=await source.readFile(new URL('../rasterexport.mjs',import.meta.url),'utf8');
 assert.match(text,/const allowGaps=mode==='luftbild'&&Boolean\(allowMissingOrtho\)/);
});

test('permission for gaps also tolerates 404 in individual STAC GeoTIFFs without concealing network errors',async()=>{
 const restore=installMocks();
 try{
  globalThis.fetch=async()=>({ok:true,json:async()=>({features:[
   {id:'missing',assets:{ortho:{href:'https://data.geo.admin.ch/test/swissimage_2025_2800-1201_0.25_2056.tif'}}},
   {id:'available',assets:{ortho:{href:'https://data.geo.admin.ch/test/swissimage_2025_2801-1201_0.25_2056.tif'}}}
  ],links:[]})});
  const original=globalThis.GeoTIFF.fromUrl;
  globalThis.GeoTIFF.fromUrl=async href=>{
    if(href.includes('2800-1201'))throw new Error('HTTP 404 Not Found');
    return original(href);
  };
  const stream=fakeStream();
  const r=await createOriginalRasterPdf(layout,'luftbild',null,[],{streamPdf:stream,allowMissingOrtho:true});
  assert.equal(r.skippedAssets,1);
  assert.ok(r.paintedBlocks>0);
  assert.ok(r.gapBlocks>0);
 }finally{restore();}
});

test('gap option rejects an entirely blank PDF',async()=>{
 const restore=installMocks();
 try{
  globalThis.GeoTIFF.fromUrl=async()=>{throw new Error('HTTP 404 Not Found');};
  const stream=fakeStream();
  await assert.rejects(createOriginalRasterPdf(layout,'luftbild',null,[],{streamPdf:stream,allowMissingOrtho:true}),/vollständig weisses Luftbild-PDF/);
  assert.equal(stream.images.length,0);
 }finally{restore();}
});

test('network failures are not silently hidden by the white-gap preference',async()=>{
 const restore=installMocks();
 try{
  globalThis.GeoTIFF.fromUrl=async()=>{throw new Error('Failed to fetch: network unavailable');};
  const stream=fakeStream();
  await assert.rejects(createOriginalRasterPdf(layout,'luftbild',null,[],{streamPdf:stream,allowMissingOrtho:true}),/network unavailable/);
 }finally{restore();}
});

test('initial UI defaults to white gaps but preserves a strict opt-out',async()=>{
 const source=await import('node:fs/promises');
 const html=await source.readFile(new URL('../index.html',import.meta.url),'utf8');
 assert.match(html,/<input id="allowMissingOrtho" type="checkbox" checked>/);
 const main=await source.readFile(new URL('../app.js',import.meta.url),'utf8');
 assert.match(main,/if\(eligible && !\$\('allowMissingOrtho'\)\.dataset\.touched\)/);
});
