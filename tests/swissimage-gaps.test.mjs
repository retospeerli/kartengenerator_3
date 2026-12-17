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
