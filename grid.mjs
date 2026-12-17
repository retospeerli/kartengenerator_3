/** Spielraster auf dem amtlichen LV95-Koordinatennetz (EPSG:2056).
 * Bei "nur vollständige Felder" verschwindet der gesamte angeschnittene
 * Randbereich. Die Karte wird NICHT gestreckt, verschoben oder neu skaliert.
 */
export function alphaLabel(index){
  let n=Math.max(0,Math.floor(index)),s='';
  do{s=String.fromCharCode(65+n%26)+s;n=Math.floor(n/26)-1;}while(n>=0);
  return s;
}
function snappedEdges(min,max,step){
  const lo=Math.ceil(min/step-1e-10)*step;
  const hi=Math.floor(max/step+1e-10)*step;
  return {lo,hi};
}
/** Bounds of all COMPLETE LV95 cells inside the selected map rectangle. */
export function completeCellBounds(l,step){
  const size=Number(step);
  if(!Number.isFinite(size)||size<100||!Number.isInteger(size/100))return null;
  const e=snappedEdges(l.b.minE,l.b.maxE,size);
  const n=snappedEdges(l.b.minN,l.b.maxN,size);
  return (e.hi>e.lo&&n.hi>n.lo)
    ?{minE:e.lo,maxE:e.hi,minN:n.lo,maxN:n.hi}:null;
}
function rangeAsc(from,to,step){
  const count=Math.round((to-from)/step);
  return Array.from({length:count+1},(_,i)=>from+i*step);
}
export function buildGameGrid(l,enabled,step,fullCellsOnly=false){
  const spacing=Number(step);
  if(!enabled)return null;
  if(!Number.isFinite(spacing)||spacing<100||!Number.isInteger(spacing/100))
    throw new Error('Rasterweite: eine positive Zahl in 100-m-Schritten eingeben.');
  const full=Boolean(fullCellsOnly);
  const b=full?completeCellBounds(l,spacing):l.b;
  if(!b)return {spacing,fullCellsOnly:full,empty:true,bounds:null,cols:[],rows:[],vertical:[],horizontal:[]};
  const e=snappedEdges(b.minE,b.maxE,spacing);
  const n=snappedEdges(b.minN,b.maxN,spacing);
  let xEdges,yEdges,vertical,horizontal;
  if(full){
    xEdges=rangeAsc(b.minE,b.maxE,spacing);
    yEdges=rangeAsc(b.minN,b.maxN,spacing).reverse();
    vertical=xEdges.slice();horizontal=yEdges.slice();
  }else{
    xEdges=[b.minE,...rangeAsc(e.lo,e.hi,spacing).filter(x=>x>b.minE+1e-9&&x<b.maxE-1e-9),b.maxE];
    yEdges=[b.maxN,...rangeAsc(n.lo,n.hi,spacing).reverse().filter(y=>y<b.maxN-1e-9&&y>b.minN+1e-9),b.minN];
    vertical=rangeAsc(e.lo,e.hi,spacing);
    horizontal=rangeAsc(n.lo,n.hi,spacing);
  }
  if(xEdges.length>2001||yEdges.length>2001)
    throw new Error('Das Spielfeld hätte über 2000 Zeilen oder Spalten. Rasterweite erhöhen.');
  const cols=xEdges.slice(0,-1).map((e0,i)=>({label:alphaLabel(i),e0,e1:xEdges[i+1],center:(e0+xEdges[i+1])/2}));
  const rows=yEdges.slice(0,-1).map((n0,i)=>({label:String(i+1),n0,n1:yEdges[i+1],center:(n0+yEdges[i+1])/2}));
  return {spacing,fullCellsOnly:full,empty:false,bounds:b,vertical,horizontal,cols,rows};
}
/** mm coordinates of the visible rectangular game field on the page. */
export function gridFrame(l,grid){
  if(!grid?.fullCellsOnly)return {x:l.margin,y:l.margin,w:l.innerW,h:l.innerH};
  if(grid.empty||!grid.bounds)return null;
  const {minE,maxE,minN,maxN}=grid.bounds;
  return {
    x:l.margin+(minE-l.b.minE)*1000/l.scale,
    y:l.margin+(l.b.maxN-maxN)*1000/l.scale,
    w:(maxE-minE)*1000/l.scale,
    h:(maxN-minN)*1000/l.scale
  };
}
/** Rectangles to paint white over chopped peripheral cells, leaving full cells intact. */
export function excludedGridRects(l,grid){
  if(!grid?.fullCellsOnly)return [];
  const frame=gridFrame(l,grid);
  if(!frame)return [{x:l.margin,y:l.margin,w:l.innerW,h:l.innerH}];
  const {x,y,w,h}=frame;
  const left=l.margin,top=l.margin,right=l.margin+l.innerW,bottom=l.margin+l.innerH;
  const rects=[
    {x:left,y:top,w:l.innerW,h:y-top},
    {x:left,y:y+h,w:l.innerW,h:bottom-(y+h)},
    {x:left,y,w:x-left,h},
    {x:x+w,y,w:right-(x+w),h}
  ];
  return rects.filter(r=>r.w>1e-8&&r.h>1e-8);
}
export function pointInFullGrid(l,grid,e,n){
  if(!grid?.fullCellsOnly)return true;
  const b=grid.bounds;
  return Boolean(b&&e>=b.minE-1e-7&&e<=b.maxE+1e-7&&n>=b.minN-1e-7&&n<=b.maxN+1e-7);
}
export function maskIncompleteCanvas(ctx,l,grid){
  if(!grid?.fullCellsOnly)return;
  ctx.save();ctx.fillStyle='#fff';
  for(const {x,y,w,h} of excludedGridRects(l,grid))ctx.fillRect(x,y,w,h);
  ctx.restore();
}
export function maskIncompletePdf(pdf,l,grid){
  if(!grid?.fullCellsOnly)return;
  pdf.saveGraphicsState?.();pdf.setFillColor(255,255,255);
  for(const {x,y,w,h} of excludedGridRects(l,grid))pdf.rect(x,y,w,h,'F');
  pdf.restoreGraphicsState?.();
}
export async function maskIncompleteStreaming(pdf,l,grid){
  if(!grid?.fullCellsOnly)return;
  for(const {x,y,w,h} of excludedGridRects(l,grid))await pdf.fillRectMm(x,y,w,h,{rgb:[255,255,255]});
}
export function gridLabelsPosition(l,grid){
  const {x,y,w,h}=gridFrame(l,grid);
  // Labels are outside the complete tiles wherever there is room.
  const top=y>=3.8?y-2.3:y+3.1;
  const bottom=l.h-(y+h)>=3.8?y+h+2.3:y+h-3.1;
  const left=x>=3.8?x-2.5:x+3.1;
  const right=l.w-(x+w)>=3.8?x+w+2.5:x+w-3.1;
  return {top,bottom,left,right};
}
export function drawGameGridCanvas(ctx,l,grid,{lineColor='rgba(45,61,84,0.55)',textColor='#2d3d54'}={}){
  if(!grid||grid.empty)return;
  const f=gridFrame(l,grid);const xy=gridLabelsPosition(l,grid);
  ctx.save();ctx.beginPath();ctx.rect(f.x,f.y,f.w,f.h);ctx.clip();
  ctx.strokeStyle=lineColor;ctx.lineWidth=.14;
  for(const e of grid.vertical){const x=l.margin+(e-l.b.minE)*1000/l.scale;
    ctx.beginPath();ctx.moveTo(x,f.y);ctx.lineTo(x,f.y+f.h);ctx.stroke();}
  for(const n of grid.horizontal){const y=l.margin+(l.b.maxN-n)*1000/l.scale;
    ctx.beginPath();ctx.moveTo(f.x,y);ctx.lineTo(f.x+f.w,y);ctx.stroke();}
  ctx.restore();
  ctx.save();ctx.font='3.1px system-ui,sans-serif';ctx.fillStyle=textColor;ctx.textAlign='center';ctx.textBaseline='middle';
  for(const col of grid.cols){const x=l.margin+(col.center-l.b.minE)*1000/l.scale;
    ctx.fillText(col.label,x,xy.top);ctx.fillText(col.label,x,xy.bottom);}
  for(const row of grid.rows){const y=l.margin+(l.b.maxN-row.center)*1000/l.scale;
    ctx.fillText(row.label,xy.left,y);ctx.fillText(row.label,xy.right,y);}
  ctx.restore();
}
export function drawGameGridPdf(pdf,l,grid){
  if(!grid||grid.empty)return;
  const f=gridFrame(l,grid),xy=gridLabelsPosition(l,grid);
  pdf.saveGraphicsState?.();pdf.setDrawColor(45,61,84);pdf.setTextColor(45,61,84);pdf.setLineWidth(.15);
  for(const e of grid.vertical){const x=l.margin+(e-l.b.minE)*1000/l.scale;
    pdf.line(x,f.y,x,f.y+f.h);}
  for(const n of grid.horizontal){const y=l.margin+(l.b.maxN-n)*1000/l.scale;
    pdf.line(f.x,y,f.x+f.w,y);}
  pdf.setFont('helvetica','normal');pdf.setFontSize(8);
  for(const col of grid.cols){const x=l.margin+(col.center-l.b.minE)*1000/l.scale;
    pdf.text(col.label,x,xy.top,{align:'center',baseline:'middle'});
    pdf.text(col.label,x,xy.bottom,{align:'center',baseline:'middle'});}
  for(const row of grid.rows){const y=l.margin+(l.b.maxN-row.center)*1000/l.scale;
    pdf.text(row.label,xy.left,y,{align:'center',baseline:'middle'});
    pdf.text(row.label,xy.right,y,{align:'center',baseline:'middle'});}
  pdf.restoreGraphicsState?.();
}
export async function drawGameGridStreaming(pdf,l,grid){
  if(!grid||grid.empty)return;
  const f=gridFrame(l,grid),xy=gridLabelsPosition(l,grid);
  for(const e of grid.vertical){const x=l.margin+(e-l.b.minE)*1000/l.scale;
    await pdf.drawLineMm(x,f.y,x,f.y+f.h,{rgb:[45,61,84],widthPt:.32});}
  for(const n of grid.horizontal){const y=l.margin+(l.b.maxN-n)*1000/l.scale;
    await pdf.drawLineMm(f.x,y,f.x+f.w,y,{rgb:[45,61,84],widthPt:.32});}
  for(const col of grid.cols){const x=l.margin+(col.center-l.b.minE)*1000/l.scale;
    await pdf.drawTextMm(col.label,x,xy.top,{align:'center',sizePt:8,rgb:[45,61,84]});
    await pdf.drawTextMm(col.label,x,xy.bottom,{align:'center',sizePt:8,rgb:[45,61,84]});}
  for(const row of grid.rows){const y=l.margin+(l.b.maxN-row.center)*1000/l.scale;
    await pdf.drawTextMm(row.label,xy.left,y,{align:'center',sizePt:8,rgb:[45,61,84]});
    await pdf.drawTextMm(row.label,xy.right,y,{align:'center',sizePt:8,rgb:[45,61,84]});}
}
