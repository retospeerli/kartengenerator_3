import {toPaper} from './core.mjs?v=3.7';
import {gridFrame,excludedGridRects,gridLabelsPosition} from './grid.mjs?v=3.7';
export const SPIELFARBEN=Object.freeze([
  ['gelb','#f0cd14'],['gruen','#0c8f48'],['rot','#df313b'],['blau','#236bc5'],
  ['hellblau','#43c0ed'],['hellgruen','#7cd442'],['rosa','#ed76a6'],
  ['violett','#8d4bc6'],['orange','#ef8a1c']
]);
export const TRANSPORT=Object.freeze({auto:'Auto / Strasse',pedestrian:'Fuss / Wanderweg',rail:'Bahn',boat:'Schiff'});
export const FIGURE_RADIUS_MM=6;
export const ROUTE_WIDTH_MM=1.05;

export function safeDrawing(data){
  if(!data||typeof data!=='object')throw new Error('Ungültige Spielfelddatei.');
  const routes=[],circles=[];
  for(const route of (Array.isArray(data.routes)?data.routes:[]).slice(0,300)){
    if(!Object.hasOwn(TRANSPORT,route.mode)||!SPIELFARBEN.some(([key])=>key===route.color))continue;
    const legs=[];
    for(const leg of (Array.isArray(route.legs)?route.legs:[]).slice(0,100)){
      if(!Array.isArray(leg.points)||leg.points.length<2||leg.points.length>200000)continue;
      const points=leg.points.map(p=>({e:Number(p.e),n:Number(p.n)}));
      if(points.every(p=>Number.isFinite(p.e)&&p.e>1700000&&p.e<3500000&&Number.isFinite(p.n)&&p.n>600000&&p.n<2000000))
        legs.push({points,distance:Number(leg.distance)||0,source:String(leg.source||'')});
    }
    if(legs.length)routes.push({id:String(route.id||'route'),mode:route.mode,color:route.color,legs});
  }
  for(const circle of (Array.isArray(data.circles)?data.circles:[]).slice(0,1000)){
    const {e,n}=circle;
    if(Number.isFinite(e)&&Number.isFinite(n)&&e>1700000&&e<3500000&&n>600000&&n<2000000)circles.push({id:String(circle.id||'circle'),e,n});
  }
  return {routes,circles};
}
export function drawingLength(drawing){return drawing.routes.reduce((a,r)=>a+r.legs.reduce((b,l)=>b+l.distance,0),0);}
export function drawingCount(drawing){return drawing.routes.length+drawing.circles.length;}
function colorCode(name){return SPIELFARBEN.find(([key])=>key===name)?.[1]||'#df313b';}
export function drawGameDrawingCanvas(ctx,l,drawing,{pending=null}={}){
  if(!drawing)return;
  ctx.save();ctx.beginPath();ctx.rect(l.margin,l.margin,l.innerW,l.innerH);ctx.clip();
  ctx.lineCap='round';ctx.lineJoin='round';
  for(const route of drawing.routes){
    for(const leg of route.legs){
      if(leg.points.length<2)continue;
      ctx.beginPath();
      for(let i=0;i<leg.points.length;i++){
        const pt=toPaper(l,leg.points[i].e,leg.points[i].n);
        if(!i)ctx.moveTo(...pt);else ctx.lineTo(...pt);
      }
      ctx.strokeStyle='rgba(255,255,255,.92)';ctx.lineWidth=ROUTE_WIDTH_MM+0.42;ctx.stroke();
      ctx.strokeStyle=colorCode(route.color);ctx.lineWidth=ROUTE_WIDTH_MM;ctx.stroke();
    }
  }
  if(pending){
    const [x,y]=toPaper(l,pending.e,pending.n);
    ctx.beginPath();ctx.arc(x,y,1.3,0,2*Math.PI);ctx.fillStyle='#ffcc00';ctx.fill();ctx.strokeStyle='#000';ctx.lineWidth=.3;ctx.stroke();
  }
  for(const figure of drawing.circles){
    const [x,y]=toPaper(l,figure.e,figure.n);
    ctx.beginPath();ctx.arc(x,y,FIGURE_RADIUS_MM,0,2*Math.PI);
    ctx.fillStyle='#fff';ctx.fill();ctx.lineWidth=.75;ctx.strokeStyle='#161616';ctx.stroke();
  }
  ctx.restore();
}
export function drawGameDrawingPdf(pdf,l,drawing){
  if(!drawing)return;
  pdf.saveGraphicsState();pdf.setLineCap('round');pdf.setLineJoin('round');
  // PDF clipping must be applied before drawing so figures at the map edges are clipped.
  pdf.rect(l.margin,l.margin,l.innerW,l.innerH,null);pdf.clip();pdf.discardPath();
  for(const route of drawing.routes)for(const leg of route.legs){
    if(leg.points.length<2)continue;
    for(const [color,width] of [['#ffffff',ROUTE_WIDTH_MM+.42],[colorCode(route.color),ROUTE_WIDTH_MM]]){
      const rgb=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16));
      pdf.setDrawColor(...rgb);pdf.setLineWidth(width);
      const pts=leg.points;
      pdf.moveTo(...toPaper(l,pts[0].e,pts[0].n));
      for(let i=1;i<pts.length;i++)pdf.lineTo(...toPaper(l,pts[i].e,pts[i].n));
      pdf.stroke();
    }
  }
  for(const figure of drawing.circles){
    const [x,y]=toPaper(l,figure.e,figure.n);
    pdf.setFillColor(255,255,255);pdf.setDrawColor(22,22,22);pdf.setLineWidth(.75);
    pdf.circle(x,y,FIGURE_RADIUS_MM,'FD');
  }
  pdf.restoreGraphicsState();
}
export async function drawGameDrawingStreaming(pdf,l,drawing){
  if(!drawing)return;
  for(const route of drawing.routes)for(const leg of route.legs){
    if(leg.points.length<2)continue;
    const xy=leg.points.map(pt=>toPaper(l,pt.e,pt.n));
    await pdf.drawPolylineMm(xy,{rgb:[255,255,255],widthMm:ROUTE_WIDTH_MM+.42,clip:l});
    const color=colorCode(route.color);
    await pdf.drawPolylineMm(xy,{rgb:[1,3,5].map(i=>parseInt(color.slice(i,i+2),16)),widthMm:ROUTE_WIDTH_MM,clip:l});
  }
  for(const figure of drawing.circles){
    const [x,y]=toPaper(l,figure.e,figure.n);
    await pdf.drawCircleMm(x,y,FIGURE_RADIUS_MM,{outlineRgb:[22,22,22],fillRgb:[255,255,255],widthMm:.75,clip:l});
  }
}
function linePointDistance(p,a,b){
  const vx=b.e-a.e,vy=b.n-a.n,wx=p.e-a.e,wy=p.n-a.n;
  const t=Math.max(0,Math.min(1,(wx*vx+wy*vy)/(vx*vx+vy*vy||1)));
  return Math.hypot(p.e-a.e-t*vx,p.n-a.n-t*vy);
}
export function findDrawingAt(l,drawing,e,n,thresholdMm=4){
  const target={e,n};const radius=thresholdMm*l.scale/1000;
  for(let i=drawing.circles.length-1;i>=0;i--){
    const f=drawing.circles[i];
    if(Math.abs(Math.hypot(f.e-e,f.n-n)-FIGURE_RADIUS_MM*l.scale/1000)<=radius||Math.hypot(f.e-e,f.n-n)<FIGURE_RADIUS_MM*l.scale/1000)
      return {type:'circle',index:i};
  }
  for(let i=drawing.routes.length-1;i>=0;i--){
    const route=drawing.routes[i];
    for(const leg of route.legs)for(let j=1;j<leg.points.length;j++)
      if(linePointDistance(target,leg.points[j-1],leg.points[j])<=radius)return {type:'route',index:i};
  }
  return null;
}
/** Add vector annotation layers to the existing whole-sheet contour SVG export. */
/** Drawings and grid over the height-contour SVG; exact white masks for cut cells. */
export function drawingGridSvg(l,drawing,grid){
  const tags=[];
  const full=Boolean(grid?.fullCellsOnly);
  if(full){
    const frame=gridFrame(l,grid);
    tags.push('<g fill="#fff" stroke="none">');
    for(const r of excludedGridRects(l,grid))tags.push(`<rect x="${r.x.toFixed(5)}" y="${r.y.toFixed(5)}" width="${r.w.toFixed(5)}" height="${r.h.toFixed(5)}"/>`);
    tags.push('</g>');
    if(frame)tags.push(`<defs><clipPath id="spielfeld-voll"><rect x="${frame.x.toFixed(5)}" y="${frame.y.toFixed(5)}" width="${frame.w.toFixed(5)}" height="${frame.h.toFixed(5)}"/></clipPath></defs>`);
  }
  if(grid&&!grid.empty){
    const f=gridFrame(l,grid),labels=gridLabelsPosition(l,grid);
    tags.push(`<g clip-path="url(#karte)" fill="none" stroke="#43556b" stroke-width=".14">`);
    for(const e of grid.vertical){const x=l.margin+(e-l.b.minE)*1000/l.scale;
      tags.push(`<line x1="${x.toFixed(4)}" x2="${x.toFixed(4)}" y1="${f.y.toFixed(4)}" y2="${(f.y+f.h).toFixed(4)}"/>`);}
    for(const n of grid.horizontal){const y=l.margin+(l.b.maxN-n)*1000/l.scale;
      tags.push(`<line y1="${y.toFixed(4)}" y2="${y.toFixed(4)}" x1="${f.x.toFixed(4)}" x2="${(f.x+f.w).toFixed(4)}"/>`);}
    tags.push('</g>','<g font-family="Arial,sans-serif" font-size="3.1" fill="#2d3d54" text-anchor="middle">');
    for(const col of grid.cols){const x=l.margin+(col.center-l.b.minE)*1000/l.scale;
      tags.push(`<text x="${x.toFixed(4)}" y="${labels.top.toFixed(4)}">${col.label}</text><text x="${x.toFixed(4)}" y="${labels.bottom.toFixed(4)}">${col.label}</text>`);}
    for(const row of grid.rows){const y=l.margin+(l.b.maxN-row.center)*1000/l.scale+1;
      tags.push(`<text x="${labels.left.toFixed(4)}" y="${y.toFixed(4)}">${row.label}</text><text x="${labels.right.toFixed(4)}" y="${y.toFixed(4)}">${row.label}</text>`);}
    tags.push('</g>');
  }
  const clip=(full&&!grid.empty)?'spielfeld-voll':'karte';
  if(grid?.empty)return tags.join('\n');
  tags.push(`<g clip-path="url(#${clip})" stroke-linejoin="round" stroke-linecap="round">`);
  for(const route of drawing.routes)for(const leg of route.legs){
    if(leg.points.length<2)continue;
    const path=leg.points.map((pt,i)=>{const [x,y]=toPaper(l,pt.e,pt.n);return `${i?'L':'M'}${x.toFixed(4)} ${y.toFixed(4)}`;}).join(' ');
    tags.push(`<path d="${path}" fill="none" stroke="#fff" stroke-width="${ROUTE_WIDTH_MM+.42}"/>`);
    tags.push(`<path d="${path}" fill="none" stroke="${colorCode(route.color)}" stroke-width="${ROUTE_WIDTH_MM}"/>`);
  }
  for(const f of drawing.circles){const [x,y]=toPaper(l,f.e,f.n);
    tags.push(`<circle cx="${x.toFixed(4)}" cy="${y.toFixed(4)}" r="${FIGURE_RADIUS_MM}" fill="#fff" stroke="#161616" stroke-width=".75"/>`);}
  tags.push('</g>');return tags.join('\n');
}
