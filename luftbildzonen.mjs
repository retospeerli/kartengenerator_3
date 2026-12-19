/** Strict 3-zone image mask for SWISSIMAGE only.
 * Zone 1: selected municipal/cantonal polygon -> original RGB (NO alteration).
 * Zone 2: Swiss territory outside that polygon -> exact v3.10.4 grayscale + white wash.
 * Zone 3: foreign territory -> uniformly brighter, lower-contrast grayscale from the exact
 *         official national border. No distance-dependent band.
 * The whole function operates on pixels, never reprojects or changes map scale.
 */
import {applyGeometryPath} from './regions.mjs?v=3.16';
import {smudgeForeignPixels} from './verwisch.mjs?v=3.16';

const WHITE_WASH=.26;  // v3.10.4 value: DO NOT change Swiss grey treatment
const boxTouches=(a,b)=>a.minE<=b.maxE&&a.maxE>=b.minE&&a.minN<=b.maxN&&a.maxN>=b.minN;
const clamp255=x=>Math.max(0,Math.min(255,Math.round(x)));
function canvas(w,h){const c=document.createElement('canvas');c.width=w;c.height=h;return c;}
const geometryPathCache=new WeakMap();
function geometryPath(geometry){
  let cached=geometryPathCache.get(geometry);if(cached)return cached;
  const origin=geometry.coordinates[0]?.[0]?.[0]||[0,0];
  const path=new Path2D();
  for(const poly of geometry.coordinates||[])for(const ring of poly){
    for(let i=0;i<ring.length;i++){
      const [e,n]=ring[i],x=e-origin[0],y=n-origin[1];
      if(i===0)path.moveTo(x,y);else path.lineTo(x,y);
    }
    path.closePath();
  }
  cached={path,origin};geometryPathCache.set(geometry,cached);return cached;
}
function getMask(geometry,w,h,transform,worldRect,scaleX,scaleY){
  if(!geometry || (geometry.bounds&&!boxTouches(geometry.bounds,worldRect)))return new Uint8ClampedArray(w*h);
  const c=canvas(w,h),ctx=c.getContext('2d');
  ctx.fillStyle='#fff';
  if(typeof Path2D==='function'){
    // A full CH polygon can have many vertices. Build it only once and let
    // Canvas apply the exact LV95->pixel transform for each PDF block.
    const {path,origin}=geometryPath(geometry);
    const [ox,oy]=transform(...origin);
    ctx.save();ctx.setTransform(scaleX,0,0,-scaleY,ox,oy);
    ctx.fill(path,'evenodd');ctx.restore();
  }else{
    applyGeometryPath(ctx,geometry,transform);ctx.fill('evenodd');
  }
  const rgba=ctx.getImageData(0,0,w,h).data;
  const result=new Uint8ClampedArray(w*h);
  for(let i=0;i<result.length;i++)result[i]=rgba[i*4+3];
  return result;
}
/** Pure per-pixel 3-zone selector. Testable independently of swisstopo/DOM. */
export function applyThreeZones(original, swissGrey, selectedMask, nationalMask, w, h){
  const out=new Uint8ClampedArray(original);
  const count=w*h;
  for(let p=0;p<count;p++){
    const i=p*4;
    if(selectedMask[p]>127)continue; // EXACT unchanged selected polygon
    if(nationalMask[p]>127){
      out[i]=swissGrey[i];out[i+1]=swissGrey[i+1];out[i+2]=swissGrey[i+2];out[i+3]=swissGrey[i+3];
      continue;
    }
    // C: the SAME luminance transform everywhere abroad, starting at the
    // exact polygon edge. No distance measurement, buffering or strokes.
    const v=clamp255(214+(swissGrey[i]-128)*.22);
    out[i]=out[i+1]=out[i+2]=v;out[i+3]=swissGrey[i+3];
  }
  return out;
}
/** Identical LV95 masks for all preview/export resolutions and block origins. */
export function aerialMasks(w,h,region,land,l,total,x0=0,y0=0){
  const sx=total.width/l.groundW,sy=total.height/l.groundH;
  const trans=(e,n)=>[(e-l.b.minE)*sx-x0,(l.b.maxN-n)*sy-y0];
  const rect={minE:l.b.minE+x0/sx,maxE:l.b.minE+(x0+w)/sx,
    maxN:l.b.maxN-y0/sy,minN:l.b.maxN-(y0+h)/sy};
  const selected=getMask(region?.geometry,w,h,trans,rect,sx,sy);
  const swiss=land?getMask(land,w,h,trans,rect,sx,sy):new Uint8ClampedArray(w*h).fill(255);
  return {selected,swiss,rect};
}

/** Opaque only on pixels eligible for the foreign brush. Used solely by preview. */
export function foreignPreviewMask(w,h,region,land,l,total){
  const {selected,swiss}=aerialMasks(w,h,region,land,l,total);
  const output=canvas(w,h),ctx=output.getContext('2d'),image=ctx.createImageData(w,h);
  for(let p=0;p<w*h;p++)if(selected[p]<128&&swiss[p]<128)image.data[p*4+3]=255;
  ctx.putImageData(image,0,0);
  return output;
}

export function renderAerialZones(raw,w,h,region,land,l,total,x0=0,y0=0,smudges=[]){
  // No highlighted commune/canton: preserve the source completely.
  if(!region?.geometry)return raw;
  const original=canvas(w,h),octx=original.getContext('2d');octx.drawImage(raw,0,0,w,h);
  const swissGrey=canvas(w,h),gctx=swissGrey.getContext('2d');
  gctx.filter='grayscale(1)';gctx.drawImage(original,0,0);gctx.filter='none';
  gctx.fillStyle=`rgba(255,255,255,${WHITE_WASH})`;gctx.fillRect(0,0,w,h);
  const {selected,swiss,rect}=aerialMasks(w,h,region,land,l,total,x0,y0);
  const zones=applyThreeZones(octx.getImageData(0,0,w,h).data,
    gctx.getImageData(0,0,w,h).data,selected,swiss,w,h);
  const result=land&&smudges.length?smudgeForeignPixels(zones,w,h,selected,swiss,rect,smudges):zones;
  const output=canvas(w,h),ctx=output.getContext('2d'),image=ctx.createImageData(w,h);
  image.data.set(result);ctx.putImageData(image,0,0);
  return output;
}
