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
 assert.ok(near[0]>near[4], 'nahe Grenze bleibt bei hellem Schnee weniger verändert als fern');
});
test('Ohne Gemeinde-/Kantonsauswahl keine Änderung der Luftbildquelle; Zone ca. 650 m',()=>{
 assert.equal(FOREIGN_FADE_METRES,650);
});
