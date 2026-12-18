import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createOriginalRasterPdf} from '../rasterexport.mjs';
import {wmsGetMapUrl} from '../mapservice.mjs';

test('SWISSIMAGE PDF module starts and swisstopo WMS helper is available',()=>{
  assert.equal(typeof createOriginalRasterPdf,'function');
  assert.equal(typeof wmsGetMapUrl,'function');
  const url=wmsGetMapUrl('ch.swisstopo.swissimage',
    {minE:2801802,minN:1206500,maxE:2802000,maxN:1206699},512,512);
  assert.match(url,/wms\.geo\.admin\.ch/);
  assert.match(url,/LAYERS=ch\.swisstopo\.swissimage/);
});
