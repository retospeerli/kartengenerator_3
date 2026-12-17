import test from 'node:test';
import assert from 'node:assert/strict';
import {bboxTilesForRegion,getAdjacentLakeGeometry,normalizeGeometry,simplifyGeometryForPreview} from '../regions.mjs';

const rect=(minE,minN,maxE,maxN)=>normalizeGeometry({type:'Polygon',coordinates:[[[minE,minN],[maxE,minN],[maxE,maxN],[minE,maxN],[minE,minN]]]});
const response=data=>({ok:true,status:200,json:async()=>data});

test('Scuol: bounding box tiles remain bounded even for very extensive communes',()=>{
  const g=rect(2650000,1180000,2750000,1280000);
  const tiles=bboxTilesForRegion(g);
  assert.ok(tiles.length>0&&tiles.length<=60,`${tiles.length} tiles`);
  assert.ok(tiles[0].minE<=g.bounds.minE);
});

test('Separated municipality polygons skip completely unrelated lake search areas',()=>{
  const g=normalizeGeometry({type:'MultiPolygon',coordinates:[
    [[[2650000,1180000],[2652000,1180000],[2652000,1182000],[2650000,1182000],[2650000,1180000]]],
    [[[2700000,1240000],[2702000,1240000],[2702000,1242000],[2700000,1242000],[2700000,1240000]]]
  ]});
  const tiles=bboxTilesForRegion(g);
  assert.ok(tiles.length<20,`${tiles.length} expected only tiles near polygons`);
});

test('Scuol: lake requests are concurrent but capped at three, and progress reaches total',async()=>{
  const old=globalThis.fetch;
  const g=rect(2670000,1180000,2695000,1205000);
  let concurrent=0,max=0,calls=0,lastProgress=null;
  globalThis.fetch=async(url)=>{
    concurrent++; max=Math.max(max,concurrent); calls++;
    await new Promise(resolve=>setTimeout(resolve,2));
    concurrent--;return response({results:[]});
  };
  try{
    const result=await getAdjacentLakeGeometry(g,undefined,{concurrency:9,onProgress:p=>{lastProgress=p;}});
    assert.ok(calls>10);
    assert.ok(max>1&&max<=3,`max concurrency was ${max}`);
    assert.equal(lastProgress.completed,lastProgress.total);
    assert.deepEqual(result.lakes,[]);
  }finally{globalThis.fetch=old;}
});

test('Scuol: aborting a previous lake search immediately prevents its completion',async()=>{
  const old=globalThis.fetch;
  const g=rect(2670000,1180000,2690000,1200000);
  const controller=new AbortController();
  let started=0;
  globalThis.fetch=async(_url,{signal}={})=>{
    started++;
    return await new Promise((_resolve,reject)=>{
      if(signal?.aborted){reject(new DOMException('Aborted','AbortError'));return;}
      signal?.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true});
    });
  };
  try{
    const promise=getAdjacentLakeGeometry(g,controller.signal);
    assert.ok(started>0);
    controller.abort();
    await assert.rejects(promise,/Abort/);
  }finally{globalThis.fetch=old;}
});

test('Preview simplification retains original full-resolution border for printing',()=>{
  const center=[2693000,1231000],pts=[];
  for(let i=0;i<4000;i++){
    const a=2*Math.PI*i/4000;
    pts.push([center[0]+12000*Math.cos(a),center[1]+11000*Math.sin(a)]);
  }
  pts.push([...pts[0]]);
  const g=normalizeGeometry({type:'Polygon',coordinates:[pts]});
  const simple=simplifyGeometryForPreview(g,3);
  assert.ok(simple.points<g.points,`expected simplification, got ${simple.points} from ${g.points}`);
  assert.equal(g.points,4001);
  assert.deepEqual(simple.coordinates[0][0][0],simple.coordinates[0][0].at(-1));
});
