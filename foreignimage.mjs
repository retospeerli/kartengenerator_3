/** Tones for the *swisstopo fallback image only*. Never apply to SWISSIMAGE COG pixels.
 * Coordinates and transition length are in LV95 metres.
 */
export const FOREIGN_BAND_METRES = 500;
const FAR = Object.freeze({contrast:0.78, brighten:17, highlights:0.62});
const NEAR = Object.freeze({contrast:0.59, brighten:20, highlights:0.48});
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
const smoothstep=t=>t*t*(3-2*t);
const NEAR_TABLE=Uint8ClampedArray.from({length:256},(_,v)=>toneGray(v,NEAR));
const FAR_TABLE=Uint8ClampedArray.from({length:256},(_,v)=>toneGray(v,FAR));

function toneGray(luma,style){
  let v=128+(luma-128)*style.contrast+style.brighten;
  if(v>210)v=210+(v-210)*style.highlights;
  return clamp(v,0,255);
}

/** Distance to a known original-COG footprint, not to the municipal boundary. */
export function distanceToRect(e,n,r){
  const dx=Math.max(r.minE-e,0,e-r.maxE);
  const dy=Math.max(r.minN-n,0,n-r.maxN);
  return Math.hypot(dx,dy);
}

export function toneFallbackRGB(r,g,b,distanceMetres=FOREIGN_BAND_METRES){
  const y=0.299*r+0.587*g+0.114*b;
  const lum=clamp(Math.round(y),0,255);
  const near=NEAR_TABLE[lum],far=FAR_TABLE[lum];
  const t=smoothstep(clamp(distanceMetres/FOREIGN_BAND_METRES,0,1));
  const v=Math.round(near*(1-t)+far*t);
  return [v,v,v];
}

/**
 * Adjust a separate WMS fallback buffer. This function cannot access or change
 * the original GeoTIFF buffer; the caller composites the originals ON TOP.
 * A coarse, bilinearly interpolated LV95 distance grid keeps A0 exports responsive.
 */
export function toneFallbackImageData(image,rect,originalFootprints=[],{bandMetres=FOREIGN_BAND_METRES}={}){
  const {width:w,height:h,data}=image;
  if(w<1||h<1) return image;
  const nearby=originalFootprints.filter(r=>r&&r.maxE+bandMetres>=rect.minE&&r.minE-bandMetres<=rect.maxE&&r.maxN+bandMetres>=rect.minN&&r.minN-bandMetres<=rect.maxN);
  const step=Math.min(16,w,h),nx=Math.ceil(w/step),ny=Math.ceil(h/step),grid=new Float32Array((nx+1)*(ny+1));
  const gW=nx+1;
  for(let gy=0;gy<=ny;gy++){
    const n=rect.maxN-(Math.min(h,gy*step)/h)*(rect.maxN-rect.minN);
    for(let gx=0;gx<=nx;gx++){
      const e=rect.minE+(Math.min(w,gx*step)/w)*(rect.maxE-rect.minE);
      let distance=bandMetres;
      for(const r of nearby){
        distance=Math.min(distance,distanceToRect(e,n,r));
        if(distance===0)break;
      }
      grid[gy*gW+gx]=distance;
    }
  }
  for(let y=0;y<h;y++){
    const gy=Math.floor(y/step),fy=(y%step)/step;
    for(let x=0;x<w;x++){
      const i=(y*w+x)*4;
      if(data[i+3]===0)continue;
      const gx=Math.floor(x/step),fx=(x%step)/step;
      const a=grid[gy*gW+gx],b=grid[gy*gW+gx+1];
      const c=grid[(gy+1)*gW+gx],d=grid[(gy+1)*gW+gx+1];
      const distance=(a+(b-a)*fx)*(1-fy)+(c+(d-c)*fx)*fy;
      const lum=clamp(Math.round(0.299*data[i]+0.587*data[i+1]+0.114*data[i+2]),0,255);
      const t=smoothstep(clamp(distance/bandMetres,0,1));
      const v=Math.round(NEAR_TABLE[lum]*(1-t)+FAR_TABLE[lum]*t);
      data[i]=data[i+1]=data[i+2]=v;
    }
  }
  return image;
}
