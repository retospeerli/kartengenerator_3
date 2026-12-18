import test from 'node:test';
import assert from 'node:assert/strict';
import {getSwissLandGeometry,resetSwissLandGeometry,validateSwissLandGeometry} from '../regions.mjs';
import {applyThreeZones} from '../luftbildzonen.mjs';

const rectangle=(minE=2480000,maxE=2830000,minN=1050000,maxN=1290000)=>({
 type:'Polygon',coordinates:[[[minE,minN],[maxE,minN],[maxE,maxN],[minE,maxN],[minE,minN]]]
});

test('national boundary fetch uses an official swisstopo CH feature and survives one HTTP failure',async()=>{
 const old=globalThis.fetch;let calls=[];
 try{
  resetSwissLandGeometry();
  globalThis.fetch=async url=>{
   calls.push(String(url));
   if(calls.length===1)return {ok:false,status:502};
   return {ok:true,json:async()=>({feature:{geometry:rectangle()}})};
  };
  const result=await getSwissLandGeometry();
  assert.equal(result.bounds.minE,2480000);
  assert.equal(result.bounds.maxN,1290000);
  assert.equal(calls.length,2);
  assert.match(calls[0],/land-flaeche\.fill\/CH/);
  assert.match(calls[1],/land-flaeche\.fill\/CH/);
  await getSwissLandGeometry();assert.equal(calls.length,2,'successful geometry is cached');
 }finally{globalThis.fetch=old;resetSwissLandGeometry();}
});

test('an unrelated tiny geometry can never be mistaken for Switzerland',()=>{
 assert.throws(()=>validateSwissLandGeometry(rectangle(2670000,2680000,1190000,1200000)),/nicht die Schweizer Landesfläche/);
});

test('failed country fetch rejects explicitly rather than claiming all pixels are Swiss',async()=>{
 const old=globalThis.fetch;
 try{
  resetSwissLandGeometry();
  globalThis.fetch=async()=>({ok:false,status:503});
  await assert.rejects(getSwissLandGeometry(),/Landesgrenze nicht geladen/);
 }finally{globalThis.fetch=old;resetSwissLandGeometry();}
});

test('foreign tone has a visible luminance separation even directly behind the border',()=>{
 const original=new Uint8ClampedArray([50,150,45,255,50,150,45,255,50,150,45,255]);
 const swiss=new Uint8ClampedArray([137,137,137,255,137,137,137,255,137,137,137,255]);
 const actual=applyThreeZones(original,swiss,Uint8Array.of(255,0,0),Uint8Array.of(255,255,0),Uint8Array.of(0,0,255),3,1);
 assert.deepEqual([...actual.slice(0,4)],[50,150,45,255]);
 assert.deepEqual([...actual.slice(4,8)],[137,137,137,255]);
 assert.ok(actual[8]-actual[4]>30,'exterior must not resemble Swiss grayscale');
});
