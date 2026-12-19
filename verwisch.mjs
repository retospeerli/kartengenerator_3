/** Optional non-destructive seam brush for foreign SWISSIMAGE pixels only.
 * Strokes use official LV95 metres, independent of preview scale / PDF DPI.
 * The national and selected-region masks ALWAYS win: A/B pixels are untouched.
 */
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
export const SMUDGE_LIMIT=5000;
// Export blocks read an extra halo that covers the full blur kernel.
export const SMUDGE_HALO=40;
export function smudgesIntersect(strokes,rect){
  return strokes.some(s=>s.points.some(p=>{
    const r=s.diameter/2;
    return p.e+r>=rect.minE&&p.e-r<=rect.maxE&&p.n+r>=rect.minN&&p.n-r<=rect.maxN;
  }));
}
export const SMUDGE_DIAMETER_DEFAULT=350;
export const SMUDGE_STRENGTH_DEFAULT=.75;

export function validateSmudges(items){
  if(!Array.isArray(items))return [];
  let count=0;
  const result=[];
  for(const stroke of items.slice(0,200)){
    if(!Array.isArray(stroke?.points))continue;
    const diameter=Number(stroke.diameter),strength=Number(stroke.strength),softness=stroke.softness===undefined?.8:Number(stroke.softness);
    if(!Number.isFinite(diameter)||diameter<25||diameter>2000||!Number.isFinite(strength)||strength<=0||strength>1||!Number.isFinite(softness)||softness<.1||softness>1)continue;
    const points=[];
    for(const pt of stroke.points){
      if(++count>SMUDGE_LIMIT)break;
      const e=Number(pt?.e),n=Number(pt?.n);
      if(e>1800000&&e<3300000&&n>700000&&n<1700000&&Number.isFinite(e)&&Number.isFinite(n))points.push({e,n});
    }
    if(points.length)result.push({id:String(stroke.id||'verwisch').slice(0,100),diameter,strength,softness,points});
    if(count>SMUDGE_LIMIT)break;
  }
  return result;
}

/** Returns a fresh RGBA buffer, or the unchanged input if no stamp intersects.
 * Buffers are already converted into zone A/B/C by applyThreeZones.
 */
export function smudgeForeignPixels(rgba,w,h,selectedMask,nationalMask,worldRect,strokes){
  if(!strokes?.length||!w||!h)return rgba;
  const width=worldRect.maxE-worldRect.minE,height=worldRect.maxN-worldRect.minN;
  if(!(width>0&&height>0))return rgba;
  const stamps=[];
  for(const stroke of strokes){
    const r=stroke.diameter/2;
    if(!(r>=12.5&&r<=1000))continue;
    for(const pt of stroke.points||[]){
      if(pt.e+r<worldRect.minE||pt.e-r>worldRect.maxE||pt.n+r<worldRect.minN||pt.n-r>worldRect.maxN)continue;
      const x=(pt.e-worldRect.minE)/width*w,y=(worldRect.maxN-pt.n)/height*h;
      const rx=r/width*w,ry=r/height*h;
      stamps.push({x,y,rx,ry,strength:clamp(Number(stroke.strength)||0,0,1),softness:clamp(Number(stroke.softness??.8),.1,1)});
    }
  }
  if(!stamps.length)return rgba;
  const valid=new Uint8Array(w*h);
  const integral=new Float64Array((w+1)*(h+1));
  const counts=new Float64Array((w+1)*(h+1));
  const stride=w+1;
  for(let y=0;y<h;y++){
    let sum=0,num=0;
    for(let x=0;x<w;x++){
      const p=y*w+x,i=p*4;
      if(selectedMask[p]<128&&nationalMask[p]<128&&rgba[i+3]>0){
        valid[p]=1;sum+=rgba[i];num++;
      }
      const q=(y+1)*stride+x+1;
      integral[q]=integral[q-stride]+sum;
      counts[q]=counts[q-stride]+num;
    }
  }
  const original=new Uint8ClampedArray(rgba),result=new Uint8ClampedArray(rgba);
  const applied=new Float32Array(w*h);
  function areaCount(arr,x0,y0,x1,y1){
    const a=y0*stride+x0,b=y0*stride+x1,c=y1*stride+x0,d=y1*stride+x1;
    return arr[d]-arr[b]-arr[c]+arr[a];
  }
  for(const stamp of stamps){
    const {x,y,rx,ry,strength,softness}=stamp;
    const x0=clamp(Math.floor(x-rx),0,w-1),x1=clamp(Math.ceil(x+rx),0,w-1);
    const y0=clamp(Math.floor(y-ry),0,h-1),y1=clamp(Math.ceil(y+ry),0,h-1);
    const blurRadius=clamp(Math.round(Math.max(rx,ry)/4*(.55+.9*softness)),2,SMUDGE_HALO);
    for(let py=y0;py<=y1;py++)for(let px=x0;px<=x1;px++){
      const dx=(px+.5-x)/rx,dy=(py+.5-y)/ry,d2=dx*dx+dy*dy;
      const p=py*w+px;
      if(d2>=1||!valid[p])continue;
      const xa=clamp(px-blurRadius,0,w),xb=clamp(px+blurRadius+1,0,w);
      const ya=clamp(py-blurRadius,0,h),yb=clamp(py+blurRadius+1,0,h);
      const n=areaCount(counts,xa,ya,xb,yb);if(n<2)continue;
      const mean=areaCount(integral,xa,ya,xb,yb)/n;
      const inside=clamp((1-Math.sqrt(d2))/Math.max(.02,softness),0,1);
      const opacity=strength*inside*inside*(3-2*inside);
      if(opacity<=applied[p])continue;
      applied[p]=opacity;
      const i=p*4;
      const adjusted=clamp(Math.round(original[i]*(1-opacity)+mean*opacity),0,255);
      result[i]=result[i+1]=result[i+2]=adjusted;
      // Alpha and every A/B pixel remain exactly unchanged.
    }
  }
  return result;
}
