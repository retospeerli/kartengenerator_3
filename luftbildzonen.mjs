/** Strict 3-zone image mask for SWISSIMAGE only.
 * Zone 1: selected municipal/cantonal polygon -> original RGB (NO alteration).
 * Zone 2: Swiss territory outside that polygon -> exact v3.10.4 grayscale + white wash.
 * Zone 3: foreign territory -> brighter, lower-contrast grayscale, graduated only
 *         on the foreign side of the official national border.
 * The whole function operates on pixels, never reprojects or changes map scale.
 */
import {applyGeometryPath} from './regions.mjs?v=3.15';
import {smudgeForeignPixels} from './verwisch.mjs?v=3.15';

export const FOREIGN_FADE_METRES=650;
const WHITE_WASH=.26;  // v3.10.4 value: DO NOT change Swiss grey treatment
const borderCache=new WeakMap();
const CELL_M=4000;
const cellId=(x,y)=>`${x}:${y}`;
const boxTouches=(a,b)=>a.minE<=b.maxE&&a.maxE>=b.minE&&a.minN<=b.maxN&&a.maxN>=b.minN;
const clamp255=x=>Math.max(0,Math.min(255,Math.round(x)));
function canvas(w,h){const c=document.createElement('canvas');c.width=w;c.height=h;return c;}

function regionSegments(geom){
  let index=borderCache.get(geom);if(index)return index;
  const cells=new Map();const segments=[];
  for(const polygon of geom.coordinates||[])for(const ring of polygon){
    for(let i=1;i<ring.length;i++){
      const a=ring[i-1],b=ring[i];
      if(a[0]===b[0]&&a[1]===b[1])continue;
      const bbox={minE:Math.min(a[0],b[0]),maxE:Math.max(a[0],b[0]),minN:Math.min(a[1],b[1]),maxN:Math.max(a[1],b[1])};
      const id=segments.length;segments.push({a,b,bbox});
      for(let e=Math.floor(bbox.minE/CELL_M);e<=Math.floor(bbox.maxE/CELL_M);e++)
        for(let n=Math.floor(bbox.minN/CELL_M);n<=Math.floor(bbox.maxN/CELL_M);n++){
          const key=cellId(e,n);if(!cells.has(key))cells.set(key,[]);cells.get(key).push(id);
        }
    }
  }
  index={segments,cells};borderCache.set(geom,index);return index;
}
function localBorderSegments(geom,rect,padding){
  const {segments,cells}=regionSegments(geom);
  const b={minE:rect.minE-padding,maxE:rect.maxE+padding,minN:rect.minN-padding,maxN:rect.maxN+padding};
  const ids=new Set();
  for(let e=Math.floor(b.minE/CELL_M);e<=Math.floor(b.maxE/CELL_M);e++)
    for(let n=Math.floor(b.minN/CELL_M);n<=Math.floor(b.maxN/CELL_M);n++)
      for(const i of cells.get(cellId(e,n))||[])ids.add(i);
  return [...ids].map(i=>segments[i]).filter(seg=>boxTouches(seg.bbox,b));
}
const geometryPathCache=new WeakMap();
function geometryPath(geometry){
  let path=geometryPathCache.get(geometry);if(path)return path;
  path=new Path2D();
  for(const poly of geometry.coordinates||[])for(const ring of poly){
    for(let i=0;i<ring.length;i++){
      const [e,n]=ring[i];
      if(i===0)path.moveTo(e,n);else path.lineTo(e,n);
    }
    path.closePath();
  }
  geometryPathCache.set(geometry,path);return path;
}
function getMask(geometry,w,h,transform,worldRect){
  if(!geometry || (geometry.bounds&&!boxTouches(geometry.bounds,worldRect)))return new Uint8ClampedArray(w*h);
  const c=canvas(w,h),ctx=c.getContext('2d');
  ctx.fillStyle='#fff';
  if(typeof Path2D==='function'){
    // A full CH polygon can have many vertices. Build it only once and let
    // Canvas apply the exact LV95->pixel transform for each PDF block.
    const [ox,oy]=transform(0,0),[ex,ey]=transform(1,0),[nx,ny]=transform(0,1);
    ctx.save();ctx.setTransform(ex-ox,ey-oy,nx-ox,ny-oy,ox,oy);
    ctx.fill(geometryPath(geometry),'evenodd');ctx.restore();
  }else{
    applyGeometryPath(ctx,geometry,transform);ctx.fill('evenodd');
  }
  const rgba=ctx.getImageData(0,0,w,h).data;
  const result=new Uint8ClampedArray(w*h);
  for(let i=0;i<result.length;i++)result[i]=rgba[i*4+3];
  return result;
}
function graduatedBorderMask(country,w,h,l,total,x0,y0,rect){
  const segments=localBorderSegments(country,rect,FOREIGN_FADE_METRES+50);
  const band=new Uint8ClampedArray(w*h);
  if(!segments.length)return band;
  const c=canvas(w,h),ctx=c.getContext('2d');
  const pixelsPerMeter=total.width/l.groundW;
  const transform=(e,n)=>[(e-l.b.minE)*pixelsPerMeter-x0,(l.b.maxN-n)*(total.height/l.groundH)-y0];
  ctx.strokeStyle='#fff';ctx.lineCap='round';ctx.lineJoin='round';
  // Graduated opacity: 8 concentric strokes, all in LV95 metres. The final
  // compositing uses this mask only on FOREIGN pixels, never inside Switzerland.
  for(let step=8;step>=1;step--){
    ctx.lineWidth=2*FOREIGN_FADE_METRES*(step/8)*pixelsPerMeter;
    ctx.globalAlpha=.15;
    ctx.beginPath();
    for(const s of segments){const [ax,ay]=transform(...s.a),[bx,by]=transform(...s.b);ctx.moveTo(ax,ay);ctx.lineTo(bx,by);}
    ctx.stroke();
  }
  ctx.globalAlpha=1;
  const d=ctx.getImageData(0,0,w,h).data;
  for(let i=0;i<band.length;i++)band[i]=d[i*4+3];
  return band;
}
/** Pure per-pixel 3-zone selector. Testable independently of swisstopo/DOM. */
export function applyThreeZones(original, swissGrey, selectedMask, nationalMask, borderBandMask, w, h){
  const out=new Uint8ClampedArray(original);
  const count=w*h;
  for(let p=0;p<count;p++){
    const i=p*4;
    if(selectedMask[p]>127)continue; // EXACT unchanged selected polygon
    if(nationalMask[p]>127){
      out[i]=swissGrey[i];out[i+1]=swissGrey[i+1];out[i+2]=swissGrey[i+2];out[i+3]=swissGrey[i+3];
      continue;
    }
    // C: strongly distinguishable from Swiss grey, already at the national
    // border. Both tones are neutral greys; snow highlights are capped while
    // dark image values are lifted. No pixel from zone A or B enters here.
    const g=swissGrey[i];
    const near=clamp255(184+(g-128)*.40); // first metre abroad
    const far=clamp255(214+(g-128)*.22);  // low-contrast distant abroad
    const nearWeight=Math.min(1,borderBandMask[p]/120);
    const v=clamp255(far*(1-nearWeight)+near*nearWeight);
    out[i]=out[i+1]=out[i+2]=v;out[i+3]=swissGrey[i+3];
  }
  return out;
}
export function renderAerialZones(raw,w,h,region,land,l,total,x0=0,y0=0,smudges=[]){
  // Only when a commune/canton is explicitly selected; otherwise entirely
  // untouched SWISSIMAGE (the original v3.10.4 behaviour).
  if(!region?.geometry)return raw;
  const original=canvas(w,h),octx=original.getContext('2d');octx.drawImage(raw,0,0,w,h);
  const swissGrey=canvas(w,h),gctx=swissGrey.getContext('2d');
  gctx.filter='grayscale(1)';gctx.drawImage(original,0,0);gctx.filter='none';
  gctx.fillStyle=`rgba(255,255,255,${WHITE_WASH})`;gctx.fillRect(0,0,w,h);
  const trans=(e,n)=>[(e-l.b.minE)/l.groundW*total.width-x0,(l.b.maxN-n)/l.groundH*total.height-y0];
  const rect={minE:l.b.minE+x0/total.width*l.groundW,maxE:l.b.minE+(x0+w)/total.width*l.groundW,
    maxN:l.b.maxN-y0/total.height*l.groundH,minN:l.b.maxN-(y0+h)/total.height*l.groundH};
  const selected=getMask(region.geometry,w,h,trans,rect);
  const swiss=land?getMask(land,w,h,trans,rect):new Uint8ClampedArray(w*h).fill(255);
  const border=land?graduatedBorderMask(land,w,h,l,total,x0,y0,rect):new Uint8ClampedArray(w*h);
  const zones=applyThreeZones(octx.getImageData(0,0,w,h).data,
    gctx.getImageData(0,0,w,h).data,selected,swiss,border,w,h);
  const result=land&&smudges.length?smudgeForeignPixels(zones,w,h,selected,swiss,rect,smudges):zones;
  const output=canvas(w,h),ctx=output.getContext('2d'),image=ctx.createImageData(w,h);
  image.data.set(result);ctx.putImageData(image,0,0);
  return output;
}
