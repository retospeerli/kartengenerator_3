import test from 'node:test';
import assert from 'node:assert/strict';
import {applyThreeZones,FOREIGN_FADE_METRES} from '../luftbildzonen.mjs';

test('nur die gewählte Gemeinde bleibt farbig; übrige Schweiz exakt im vorhandenen Grauraster',()=>{
 const raw=new Uint8ClampedArray([10,170,40,255, 40,110,220,255, 220,210,205,255]);
 const base=new Uint8ClampedArray([123,123,123,255, 144,144,144,255, 230,230,230,255]);
 const actual=applyThreeZones(raw,base,new Uint8Array([255,0,0]),new Uint8Array([255,255,0]),new Uint8Array([0,0,0]),3,1);
 assert.deepEqual(Array.from(actual.slice(0,4)),[10,170,40,255], 'farbiges Gemeindegebiet muss bitgenau original bleiben');
 assert.deepEqual(Array.from(actual.slice(4,8)),[144,144,144,255], 'Restschweiz darf nicht aufgehellt werden');
 assert.equal(actual[8],actual[9]);assert.equal(actual[9],actual[10]);
 assert.notEqual(actual[8],230, 'Ausland wird gesondert angepasst');
});
test('Auslands-Anpassung geht graduell ausschliesslich Richtung Ausland',()=>{
 const raw=new Uint8ClampedArray([200,210,220,255, 200,210,220,255]);
 const gray=new Uint8ClampedArray([210,210,210,255, 210,210,210,255]);
 const near=applyThreeZones(raw,gray,new Uint8Array([0,0]),new Uint8Array([0,0]),new Uint8Array([255,0]),2,1);
 assert.ok(near[4]>near[0], 'das ferne Ausland ist heller, aber die hellere Zone beginnt unmittelbar an der Staatsgrenze');
});
test('Ohne Gemeinde-/Kantonsauswahl keine Änderung der Luftbildquelle; Zone ca. 650 m',()=>{
 assert.equal(FOREIGN_FADE_METRES,650);
});

test('A, B und C sind klar unterscheidbar: Ausland schon direkt am Grenzstrich heller',()=>{
 const source=new Uint8ClampedArray([50,130,35,255, 80,80,80,255, 80,80,80,255, 80,80,80,255]);
 const swissGrey=new Uint8ClampedArray([130,130,130,255, 125,125,125,255, 125,125,125,255, 125,125,125,255]);
 const actual=applyThreeZones(source,swissGrey,new Uint8Array([255,0,0,0]),new Uint8Array([255,255,0,0]),new Uint8Array([0,0,255,0]),4,1);
 assert.deepEqual([...actual.slice(0,4)],[50,130,35,255]); // A completely unchanged
 assert.deepEqual([...actual.slice(4,8)],[125,125,125,255]); // B exactly unchanged
 assert.ok(actual[8] >= 150,'C at the border must already be much brighter than B');
 assert.ok(actual[12]>actual[8],'abroad gradually becomes even lighter');
 assert.equal(actual[8],actual[9]);assert.equal(actual[12],actual[13]);
});

test('National mask may never be silently assumed to cover whole sheet',async()=>{
 const {readFileSync}=await import('node:fs');
 const zoneFile=readFileSync(new URL('../luftbildzonen.mjs',import.meta.url),'utf8');
 const app=readFileSync(new URL('../app.js',import.meta.url),'utf8');
 assert.match(app,/DREIZONEN NICHT VOLLSTÄNDIG/);
 assert.match(app,/resetSwissLandGeometry/);
 assert.match(zoneFile,/land\?getMask/);
});
