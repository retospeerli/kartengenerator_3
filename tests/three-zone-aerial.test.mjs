import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {aerialZoneColour,colourizeBlock} from '../rasterexport.mjs';
import {getCountryGeometry,normalizeGeometry} from '../regions.mjs';

const polygon=(x0,y0,x1,y1)=>normalizeGeometry({type:'Polygon',coordinates:[
  [[x0,y0],[x1,y0],[x1,y1],[x0,y1],[x0,y0]]
]});

class FakeCanvas {
  constructor(w=0,h=0,colour=[0,0,0,0]){
    this._width=w;this._height=h;this.pixels=new Uint8ClampedArray(w*h*4);
    for(let i=0;i<this.pixels.length;i+=4)this.pixels.set(colour,i);
    this.ctx=new FakeContext(this);
  }
  get width(){return this._width;}
  set width(v){this._width=v;this.pixels=new Uint8ClampedArray(v*this._height*4);}
  get height(){return this._height;}
  set height(v){this._height=v;this.pixels=new Uint8ClampedArray(v*this._width*4);}
  getContext(){return this.ctx;}
}
class FakeContext {
  constructor(canvas){this.canvas=canvas;this.path=[];this.ring=null;this.fillStyle='#fff';}
  beginPath(){this.path=[];this.ring=null;}
  moveTo(x,y){this.ring=[[x,y]];this.path.push(this.ring);}
  lineTo(x,y){this.ring.push([x,y]);}
  closePath(){}
  fill(){
    const {canvas}=this;
    for(let y=0;y<canvas.height;y++)for(let x=0;x<canvas.width;x++){
      let hits=0;
      for(const pts of this.path){
        let inside=false;
        for(let i=0,j=pts.length-1;i<pts.length;j=i++){
          const [xi,yi]=pts[i],[xj,yj]=pts[j];
          if(((yi>y+.5)!==(yj>y+.5))&&x+.5<(xj-xi)*(y+.5-yi)/(yj-yi)+xi)inside=!inside;
        }
        if(inside)hits++;
      }
      if(hits%2){const k=(y*canvas.width+x)*4;canvas.pixels.set([255,255,255,255],k);}
    }
  }
  drawImage(src){this.canvas.pixels.set(src.pixels);}
  getImageData(){return {width:this.canvas.width,height:this.canvas.height,data:new Uint8ClampedArray(this.canvas.pixels)};}
  putImageData(image){this.canvas.pixels.set(image.data);}
}

function colourPixel(canvas,x,y){return [...canvas.pixels.slice((y*canvas.width+x)*4,(y*canvas.width+x)*4+3)];}

test('selected municipality is coloured; Swiss remainder original gray; foreign side separately lightened',()=>{
  const old=globalThis.document;
  globalThis.document={createElement:(name)=>name==='canvas'?new FakeCanvas():null};
  try{
    const raw=new FakeCanvas(120,80,[50,140,100,255]);
    const region={geometry:polygon(2600400,1200000,2600700,1200800),countryGeometry:polygon(2600200,1200000,2601000,1200800),lakeGeometries:[]};
    const l={b:{minE:2600000,maxN:1200800},groundW:1200,groundH:800};
    const out=colourizeBlock(raw,120,80,region,l,{width:120,height:80},0,0,'luftbild');
    const selected=colourPixel(out,55,40),swiss=colourPixel(out,30,40),foreign=colourPixel(out,5,40);
    assert.deepEqual(selected,[50,140,100],'strictly selected municipality keeps original colour');
    assert.equal(swiss[0],swiss[1]);assert.equal(swiss[1],swiss[2]);
    assert.deepEqual(swiss,aerialZoneColour([50,140,100],'swiss'),'Swiss gray is exact legacy 26% white-veil gray');
    assert.equal(foreign[0],foreign[1]);assert.equal(foreign[1],foreign[2]);
    assert.ok(foreign[0]>swiss[0], 'foreign midtone should be lighter than Swiss gray');
    assert.deepEqual(colourPixel(raw,55,40),[50,140,100],'source pixels must never be modified');
  }finally{globalThis.document=old;}
});

test('selected area remains coloured even if the national border fails to load',()=>{
  const old=globalThis.document;
  globalThis.document={createElement:()=>new FakeCanvas()};
  try{
    const raw=new FakeCanvas(120,80,[40,160,90,255]);
    const region={geometry:polygon(2600400,1200000,2600700,1200800),countryGeometry:null};
    const l={b:{minE:2600000,maxN:1200800},groundW:1200,groundH:800};
    const out=colourizeBlock(raw,120,80,region,l,{width:120,height:80},0,0,'luftbild');
    assert.deepEqual(colourPixel(out,55,40),[40,160,90]);
    assert.deepEqual(colourPixel(out,30,40),aerialZoneColour([40,160,90],'swiss'));
  }finally{globalThis.document=old;}
});

test('source uses CH identifier and activates selection before asynchronous national border request',()=>{
  const regions=readFileSync(new URL('../regions.mjs',import.meta.url),'utf8');
  const app=readFileSync(new URL('../app.js',import.meta.url),'utf8');
  assert.match(regions,/\/CH\?sr=2056/);
  assert.doesNotMatch(regions,/const ids=\[0,1,2/);
  const start=app.indexOf('async function assignRegion('),done=app.indexOf('async function findMunicipality(',start);
  const assign=app.slice(start,done);
  assert.ok(assign.indexOf('selectedRegion=selection')>=0);
  assert.ok(assign.indexOf('selectedRegion=selection')<assign.indexOf('void getCountryGeometry()'));
  assert.doesNotMatch(assign,/await getCountryGeometry/);
});

test('foreign bright snow is attenuated and midtone land is lighter than Swiss gray',()=>{
  for(const rgb of [[50,140,100],[110,110,110],[175,175,175]]){
    const swiss=aerialZoneColour(rgb,'swiss')[0];
    const foreign=aerialZoneColour(rgb,'foreign',250)[0];
    assert.ok(foreign>=swiss,`foreign luma ${rgb} ought to be at least as light`);
  }
  assert.ok(aerialZoneColour([250,250,250],'foreign',200)[0]<240);
});

test('foreign tonal correction is continuous across adjacent PDF image blocks',()=>{
  const old=globalThis.document;
  globalThis.document={createElement:()=>new FakeCanvas()};
  try{
    const region={geometry:polygon(2600300,1200000,2600360,1200800),
      countryGeometry:polygon(2600200,1200000,2600450,1200800)};
    const l={b:{minE:2600000,maxN:1200800},groundW:1200,groundH:800};
    const first=colourizeBlock(new FakeCanvas(60,80,[50,140,100,255]),60,80,region,l,{width:120,height:80},0,0,'luftbild');
    const second=colourizeBlock(new FakeCanvas(60,80,[50,140,100,255]),60,80,region,l,{width:120,height:80},60,0,'luftbild');
    const a=colourPixel(first,59,40)[0],b=colourPixel(second,0,40)[0];
    assert.ok(Math.abs(a-b)<=2,`PDF block seam creates a ${Math.abs(a-b)} gray-level step`);
  }finally{globalThis.document=old;}
});

test('country boundary is fetched with the documented swisstopo CH feature ID',async()=>{
  const previous=globalThis.fetch;
  const urls=[];
  globalThis.fetch=async(url)=>{
    urls.push(String(url));
    return {ok:true,json:async()=>({feature:{geometry:{type:'Polygon',coordinates:[
      [[2500000,1100000],[2750000,1100000],[2750000,1280000],[2500000,1280000],[2500000,1100000]]
    ]}}})};
  };
  try{
    const country=await getCountryGeometry();
    assert.equal(country.bounds.minE,2500000);
    assert.equal(country.bounds.maxN,1280000);
    assert.equal(urls.length,1);
    assert.match(urls[0],/\/ch\.swisstopo\.swissboundaries3d-land-flaeche\.fill\/CH\?/);
  }finally{globalThis.fetch=previous;}
});
