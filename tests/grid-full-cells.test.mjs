import test from 'node:test';
import assert from 'node:assert/strict';
import {
  alphaLabel,buildGameGrid,completeCellBounds,gridFrame,excludedGridRects,
  maskIncompletePdf,maskIncompleteStreaming,pointInFullGrid,drawGameGridStreaming
} from '../grid.mjs';
import {drawingGridSvg} from '../spiel.mjs';

const l={w:580,h:480,margin:5,innerW:570,innerH:470,scale:1000,
  b:{minE:2600055,maxE:2600625,minN:1200075,maxN:1200545}};

test('official LV95 boundaries are rounded inwards to complete 100m cells',()=>{
  assert.deepEqual(completeCellBounds(l,100),{
    minE:2600100,maxE:2600600,minN:1200100,maxN:1200500
  });
  const g=buildGameGrid(l,true,100,true);
  assert.equal(g.cols.length,5);assert.equal(g.rows.length,4);
  assert.deepEqual(g.cols.map(x=>x.label),['A','B','C','D','E']);
  assert.deepEqual(g.rows.map(x=>x.label),['1','2','3','4']);
  assert.deepEqual(g.vertical,[2600100,2600200,2600300,2600400,2600500,2600600]);
  assert.deepEqual(g.horizontal,[1200500,1200400,1200300,1200200,1200100]);
});
test('remaining cells are always square in millimetres',()=>{
  const g=buildGameGrid(l,true,100,true);
  const mm=100*1000/l.scale;
  const f=gridFrame(l,g);
  assert.equal(f.w,5*mm);assert.equal(f.h,4*mm);
  assert.equal(f.x,50);assert.equal(f.y,50);
  const masks=excludedGridRects(l,g);
  assert.equal(masks.length,4);
  const blankArea=masks.reduce((sum,{w,h})=>sum+w*h,0);
  assert.equal(blankArea,l.innerW*l.innerH-f.w*f.h);
  assert.equal(pointInFullGrid(l,g,2600200,1200200),true);
  assert.equal(pointInFullGrid(l,g,2600060,1200200),false);
  assert.equal(pointInFullGrid(l,g,2600200,1200530),false);
});
test('option off preserves partial edge cells',()=>{
  const g=buildGameGrid(l,true,100,false);
  assert.equal(g.cols.length,7);assert.equal(g.rows.length,6);
  assert.deepEqual(excludedGridRects(l,g),[]);
  assert.deepEqual(gridFrame(l,g),{x:5,y:5,w:570,h:470});
  assert.equal(pointInFullGrid(l,g,2600055,1200545),true);
  assert.equal(buildGameGrid(l,false,100,true),null);
});
test('A..Z, AA.. works with large grids',()=>{
  const huge={...l,b:{...l.b,maxE:2603655},innerW:3600,w:3610};
  const g=buildGameGrid(huge,true,100,true);
  assert.equal(g.cols[0].label,'A');assert.equal(g.cols[25].label,'Z');
  assert.equal(g.cols[26].label,'AA');assert.equal(g.cols[27].label,'AB');
  assert.equal(alphaLabel(701),'ZZ');assert.equal(alphaLabel(702),'AAA');
});
test('no full tile causes explicit empty field and white map',()=>{
  const tiny={...l,b:{minE:2600055,maxE:2600099,minN:1200075,maxN:1200099}};
  const g=buildGameGrid(tiny,true,100,true);
  assert.equal(g.empty,true);assert.equal(gridFrame(tiny,g),null);
  assert.deepEqual(excludedGridRects(tiny,g),[{x:5,y:5,w:570,h:470}]);
});
test('PDF masks draw four white vector regions, not raster resampling',()=>{
  const g=buildGameGrid(l,true,100,true);const calls=[];
  const pdf={saveGraphicsState:()=>calls.push('save'),restoreGraphicsState:()=>calls.push('restore'),
    setFillColor:(...a)=>calls.push(['color',...a]),rect:(...a)=>calls.push(['rect',...a])};
  maskIncompletePdf(pdf,l,g);
  assert.equal(calls.filter(c=>Array.isArray(c)&&c[0]==='rect').length,4);
  assert.deepEqual(calls[1],['color',255,255,255]);
});
test('streaming draws white masks and full grid labels in correct order',async()=>{
  const g=buildGameGrid(l,true,100,true),commands=[];
  const pdf={fillRectMm:async(...a)=>commands.push(['fill',...a]),
    drawLineMm:async(...a)=>commands.push(['line',...a]),
    drawTextMm:async(...a)=>commands.push(['text',...a])};
  await maskIncompleteStreaming(pdf,l,g);await drawGameGridStreaming(pdf,l,g);
  assert.equal(commands.filter(x=>x[0]==='fill').length,4);
  assert.equal(commands.filter(x=>x[0]==='line').length,11);
  const labels=commands.filter(x=>x[0]==='text').map(x=>x[1]);
  assert.equal(labels.filter(x=>x==='A').length,2);assert.equal(labels.filter(x=>x==='1').length,2);
});
test('height SVG masks cut cells and clips figures to complete grid',()=>{
  const g=buildGameGrid(l,true,100,true);
  const svg=drawingGridSvg(l,{routes:[],circles:[{e:2600200,n:1200200}]},g);
  assert.match(svg,/spielfeld-voll/);assert.match(svg,/fill="#fff"/);
  assert.match(svg,/clip-path="url\(#spielfeld-voll\)"/);
  assert.match(svg,/>A<\/text>/);assert.match(svg,/>1<\/text>/);
});
