import test from 'node:test';
import assert from 'node:assert/strict';
import {applyThreeZones,renderAerialZones} from '../luftbildzonen.mjs';

test('Gemeinde original, übrige Schweiz unverändert, Ausland eigene Graustufen',()=>{
 const raw=new Uint8ClampedArray([10,170,40,255,40,110,220,255,220,210,205,255]);
 const base=new Uint8ClampedArray([123,123,123,255,144,144,144,255,230,230,230,255]);
 const actual=applyThreeZones(raw,base,Uint8Array.of(255,0,0),Uint8Array.of(255,255,0),3,1);
 assert.deepEqual([...actual.slice(0,4)],[10,170,40,255]);
 assert.deepEqual([...actual.slice(4,8)],[144,144,144,255]);
 assert.equal(actual[8],actual[9]);assert.equal(actual[9],actual[10]);assert.notEqual(actual[8],230);
});
test('no strips: identical foreign brightness for identical source, immediately at national border',()=>{
 const count=100,raw=new Uint8ClampedArray(count*4),gray=new Uint8ClampedArray(count*4);
 for(let i=0;i<count;i++){raw.set([100,125,130,255],i*4);gray.set([125,125,125,255],i*4);}
 const swiss=new Uint8Array(count);swiss.fill(255,0,49);
 const actual=applyThreeZones(raw,gray,new Uint8Array(count),swiss,count,1);
 assert.equal(actual[48*4],125);
 assert.ok(actual[49*4]>160);
 for(let i=49;i<count;i++)assert.equal(actual[i*4],actual[49*4]);
});
test('without selection raw canvas returned unchanged',()=>{
 const raw={};
 assert.strictEqual(renderAerialZones(raw,100,100,null,null,null,null),raw);
});
test('polygon path is not stroked or distance-buffered; missing geometry is explicit',async()=>{
 const {readFileSync}=await import('node:fs');
 const zoneFile=readFileSync(new URL('../luftbildzonen.mjs',import.meta.url),'utf8');
 const app=readFileSync(new URL('../app.js',import.meta.url),'utf8');
 assert.match(app,/DREIZONEN NICHT VOLLSTÄNDIG/);
 assert.match(app,/resetSwissLandGeometry/);
 assert.match(zoneFile,/land\?getMask/);
 assert.doesNotMatch(zoneFile,/graduatedBorderMask|FOREIGN_FADE|ctx\.stroke\(/);
});
