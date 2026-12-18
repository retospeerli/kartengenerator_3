import {toPaper} from './core.mjs?v=3.11';
import {wmsGetMapUrl} from './mapservice.mjs?v=3.11';
import {choosePrintProduct,discoverPrintAssets,printPixels,expectedNativeDpi,verifyTileCoverage} from './printdata.mjs?v=3.11';
import {applyGeometryPath,highlightParts} from './regions.mjs?v=3.13';
const MASK_LIGHTEN_ALPHA=.26;

/** Confirm missing objects only (not network, access or decoding errors). */
function isUnavailableCog(error){
  const status=Number(error?.status ?? error?.statusCode ?? error?.response?.status);
  if(status===404||status===410)return true;
  const msg=String(error?.message||error||'');
  return /\b(?:HTTP|status|response|code)\s*[:=-]?\s*(?:404|410)\b|\b(?:404\s+Not Found|410\s+Gone)\b/i.test(msg);
}


async function fetchSwissimageFallback(bounds,w,h,signal){
  const url=wmsGetMapUrl('ch.swisstopo.swissimage',bounds,Math.max(1,Math.round(w)),Math.max(1,Math.round(h)),'image/jpeg');
  const r=await fetch(url,{signal,cache:'force-cache'});
  if(!r.ok)throw new Error(`swisstopo-WMS (${r.status})`);
  const blob=await r.blob();
  const bmp=await createImageBitmap(blob);
  const c=createCanvas(w,h),ctx=c.getContext('2d');
  ctx.drawImage(bmp,0,0,w,h);
  bmp.close?.();
  return c;
}
function intersection(a,b){
  const minE=Math.max(a.minE,b.minE),maxE=Math.min(a.maxE,b.maxE);
  const minN=Math.max(a.minN,b.minN),maxN=Math.min(a.maxN,b.maxN);
  return minE<maxE&&minN<maxN?{minE,maxE,minN,maxN}:null;
}
function sourceBounds(bb){return {minE:bb[0],minN:bb[1],maxE:bb[2],maxN:bb[3]};}
function createCanvas(w,h){const c=document.createElement('canvas');c.width=w;c.height=h;return c;}
/** Three mutually exclusive image zones, determined by official LV95 polygons:
 *  1 selected municipality/canton: original colour
 *  2 Switzerland outside selection: the original gray + .26 white veil
 *  3 foreign territory: lightened, reduced contrast, with 700m foreign-side ramp
 * The selected region is drawn independently of the country lookup.
 * The source image and its Swiss colour pixels are NEVER modified in-place.
 */
export function aerialZoneColour(v,zone,foreignDistance=700,blendEnabled=true){
  const lum=0.2126*v[0]+0.7152*v[1]+0.0722*v[2];
  if(zone==='selected')return v.slice(0,3);
  if(zone==='swiss'){
    const grey=Math.max(0,Math.min(255,Math.round(lum+(255-lum)*MASK_LIGHTEN_ALPHA)));
    return [grey,grey,grey];
  }
  // 700m gradient *inside foreign territory only*. White snow is damped.
  const t=blendEnabled?Math.max(0,Math.min(1,foreignDistance/700)):1;
  const smooth=t*t*(3-2*t);
  const contrast=.60+(.76-.60)*smooth;
  const bright=44+(42-44)*smooth;
  const highlight=.44+(.60-.44)*smooth;
  let gray=128+(lum-128)*contrast+bright;
  if(gray>204)gray=204+(gray-204)*highlight;
  gray=Math.max(0,Math.min(255,Math.round(gray)));
  return [gray,gray,gray];
}
function makeGeometryMask(w,h,geometry,l,total,x0,y0){
  const mask=createCanvas(w,h),ctx=mask.getContext('2d');
  ctx.fillStyle='#fff';
  applyGeometryPath(ctx,geometry,(e,n)=>transformToBlock(l,total,x0,y0,e,n));
  ctx.fill('evenodd');
  return ctx.getImageData(0,0,w,h).data;
}
// Boundary-indexed distance to the real LV95 land polygon. A separate
// 512-pixel PDF block may lie completely outside Switzerland but be only
// 20 metres from its border: local-only mask distance creates visible seams
// at BLOCK EDGES. The shared map-coordinate index avoids those artefacts.
const borderIndexCache=new WeakMap();
const BORDER_CELL=4000;
function countryBorderIndex(geometry){
  let index=borderIndexCache.get(geometry);if(index)return index;
  const cells=new Map(),segments=[];
  for(const poly of geometry.coordinates)for(const ring of poly){
    for(let i=1;i<ring.length;i++){
      const [a,b]=[ring[i-1],ring[i]];
      const seg={ax:a[0],ay:a[1],bx:b[0],by:b[1],
        minE:Math.min(a[0],b[0]),maxE:Math.max(a[0],b[0]),
        minN:Math.min(a[1],b[1]),maxN:Math.max(a[1],b[1])};
      const id=segments.push(seg)-1;
      for(let cy=Math.floor(seg.minN/BORDER_CELL);cy<=Math.floor(seg.maxN/BORDER_CELL);cy++)
        for(let cx=Math.floor(seg.minE/BORDER_CELL);cx<=Math.floor(seg.maxE/BORDER_CELL);cx++){
          const key=`${cx},${cy}`;
          if(!cells.has(key))cells.set(key,[]);
          cells.get(key).push(id);
        }
    }
  }
  index={cells,segments};borderIndexCache.set(geometry,index);return index;
}
function segmentsAroundBlock(geometry,rect,limit){
  const {cells,segments}=countryBorderIndex(geometry),ids=new Set();
  for(let cy=Math.floor((rect.minN-limit)/BORDER_CELL);cy<=Math.floor((rect.maxN+limit)/BORDER_CELL);cy++)
    for(let cx=Math.floor((rect.minE-limit)/BORDER_CELL);cx<=Math.floor((rect.maxE+limit)/BORDER_CELL);cx++)
      for(const id of cells.get(`${cx},${cy}`)||[])ids.add(id);
  return [...ids].map(id=>segments[id]).filter(s=>
    s.maxE+limit>=rect.minE&&s.minE-limit<=rect.maxE&&
    s.maxN+limit>=rect.minN&&s.minN-limit<=rect.maxN);
}
function pointSegmentDistance(e,n,s){
  const dx=s.bx-s.ax,dy=s.by-s.ay,length=dx*dx+dy*dy;
  const t=length?Math.max(0,Math.min(1,((e-s.ax)*dx+(n-s.ay)*dy)/length)):0;
  return Math.hypot(e-(s.ax+t*dx),n-(s.ay+t*dy));
}
function borderDistanceGrid(geometry,l,total,x0,y0,w,h,range=700){
  if(!geometry)return null;
  const rect={minE:l.b.minE+x0/total.width*l.groundW,
    maxE:l.b.minE+(x0+w)/total.width*l.groundW,
    maxN:l.b.maxN-y0/total.height*l.groundH,
    minN:l.b.maxN-(y0+h)/total.height*l.groundH};
  const segments=segmentsAroundBlock(geometry,rect,range);
  if(!segments.length)return null;
  const step=16,nx=Math.ceil(w/step),ny=Math.ceil(h/step),values=new Float32Array((nx+1)*(ny+1));
  for(let gy=0;gy<=ny;gy++)for(let gx=0;gx<=nx;gx++){
    const xx=Math.min(w,gx*step),yy=Math.min(h,gy*step);
    const e=l.b.minE+(x0+xx)/total.width*l.groundW;
    const n=l.b.maxN-(y0+yy)/total.height*l.groundH;
    let d=range;
    for(const seg of segments){
      const candidate=pointSegmentDistance(e,n,seg);
      if(candidate<d)d=candidate;
      if(d===0)break;
    }
    values[gy*(nx+1)+gx]=d;
  }
  return {values,nx,step,w,h};
}
function sampleBorderDistance(grid,x,y){
  if(!grid)return 700;
  const {values,nx,step}=grid;
  const gx=Math.floor(x/step),gy=Math.floor(y/step);
  const fx=(x%step)/step,fy=(y%step)/step;
  const a=values[gy*(nx+1)+gx],b=values[gy*(nx+1)+gx+1],
        c=values[(gy+1)*(nx+1)+gx],d=values[(gy+1)*(nx+1)+gx+1];
  return (a+(b-a)*fx)*(1-fy)+(c+(d-c)*fx)*fy;
}
function composeAerialZones(raw,w,h,region,country,l,total,x0,y0,{softenOutside=true}={}){
  // IMPORTANT: even if the national border is not available, the selected
  // municipality/canton is still visible in colour immediately.
  const selectedMasks=[region.geometry].filter(Boolean).map(g=>makeGeometryMask(w,h,g,l,total,x0,y0));
  const nationalMask=country?makeGeometryMask(w,h,country,l,total,x0,y0):null;
  const distances=nationalMask&&softenOutside?
    borderDistanceGrid(country,l,total,x0,y0,w,h):null;
  const target=createCanvas(w,h),ctx=target.getContext('2d');
  ctx.drawImage(raw,0,0);
  const image=ctx.getImageData(0,0,w,h),d=image.data;
  for(let i=0,p=0;i<d.length;i+=4,p++){
    if(!d[i+3])continue;
    const selection=selectedMasks.reduce((a,mask)=>Math.max(a,mask[i+3]),0)/255;
    const swiss=nationalMask?nationalMask[i+3]/255:1;
    const v=[d[i],d[i+1],d[i+2]];
    const swissColour=aerialZoneColour(v,'swiss');
    const foreignColour=aerialZoneColour(v,'foreign',distances?sampleBorderDistance(distances,p%w,Math.floor(p/w)):700,softenOutside);
    // Antialiasing along exact administrative borders: outside -> Swiss -> selected.
    for(let j=0;j<3;j++){
      const underlying=swissColour[j]*swiss+foreignColour[j]*(1-swiss);
      d[i+j]=Math.round(underlying*(1-selection)+v[j]*selection);
    }
  }
  ctx.putImageData(image,0,0);return target;
}

function transformToBlock(l,total,x0,y0,e,n){
  return [(e-l.b.minE)/l.groundW*total.width-x0,(l.b.maxN-n)/l.groundH*total.height-y0];
}
/** Render only the area of a COG intersecting this 512-pixel print block. */
export async function paintSourceBlock(ctx,source,rect,l,total,x0,y0,signal){
  const overlap=intersection(rect,source.bounds);if(!overlap)return false;
  if(signal?.aborted)throw new DOMException('Abgebrochen','AbortError');
  const {image,bb}=source;
  const rx=(bb[2]-bb[0])/image.getWidth(),ry=(bb[3]-bb[1])/image.getHeight();
  const c0=Math.max(0,Math.floor((overlap.minE-bb[0])/rx)-1);
  const c1=Math.min(image.getWidth(),Math.ceil((overlap.maxE-bb[0])/rx)+1);
  const r0=Math.max(0,Math.floor((bb[3]-overlap.maxN)/ry)-1);
  const r1=Math.min(image.getHeight(),Math.ceil((bb[3]-overlap.minN)/ry)+1);
  if(c1<=c0||r1<=r0)return false;
  const srcMinE=bb[0]+c0*rx,srcMaxN=bb[3]-r0*ry;
  const srcW=(c1-c0)*rx,srcH=(r1-r0)*ry;
  const destWidth=srcW/l.groundW*total.width;
  const destHeight=srcH/l.groundH*total.height;
  // COG server range access: request downsampled pixels, never decode full map sheets.
  const readW=Math.max(1,Math.min(1024,Math.ceil(destWidth)));
  const readH=Math.max(1,Math.min(1024,Math.ceil(destHeight)));
  const rgb=await image.readRGB({window:[c0,r0,c1,r1],width:readW,height:readH,enableAlpha:true,interleave:true,resampleMethod:'bilinear',pool:null,signal});
  if(signal?.aborted)throw new DOMException('Abgebrochen','AbortError');
  const samples=rgb.length/(readW*readH);
  if(samples!==3&&samples!==4)throw new Error('COG-Decoder hat unerwartete Farbkanäle geliefert.');
  const patch=createCanvas(readW,readH),pctx=patch.getContext('2d');
  const data=pctx.createImageData(readW,readH);
  for(let i=0,j=0;i<rgb.length;i+=samples,j+=4){
    data.data[j]=rgb[i];data.data[j+1]=rgb[i+1];data.data[j+2]=rgb[i+2];
    data.data[j+3]=samples===4?rgb[i+3]:255;
  }
  pctx.putImageData(data,0,0);
  const [px,py]=transformToBlock(l,total,x0,y0,srcMinE,srcMaxN);
  ctx.drawImage(patch,px,py,destWidth,destHeight);
  return true;
}
/** If a canton or commune is selected: gray outside, full colour inside, including polygon holes. */
export function colourizeBlock(raw,w,h,region,l,total,x0,y0,mode,{softenOutside=true}={}){
  if(mode==='luftbild'){
    if(!region)return raw;
    return composeAerialZones(raw,w,h,region,region.countryGeometry||null,l,total,x0,y0,{softenOutside});
  }
  if(mode!=='grau'&&!region)return raw;
  const out=createCanvas(w,h),ctx=out.getContext('2d');
  ctx.filter='grayscale(1)';ctx.drawImage(raw,0,0);ctx.filter='none';
  if(region&&mode!=='grau'){
    ctx.fillStyle=`rgba(255,255,255,${MASK_LIGHTEN_ALPHA})`;
    ctx.fillRect(0,0,w,h);
    for(const geometry of highlightParts(region)){
      ctx.save();
      applyGeometryPath(ctx,geometry,(e,n)=>transformToBlock(l,total,x0,y0,e,n));
      ctx.clip('evenodd');ctx.drawImage(raw,0,0);ctx.restore();
    }
  }
  return out;
}
/** Open TIFFs by Range requests, then draw and embed one page at 508 dpi in 512x512 chunks. */
export async function createOriginalRasterPdf(l,mode,region,localFiles,{signal,onProgress=()=>{},freshPdf,addAttribution,drawPdfOverlay=null,drawStreamOverlay=null,allowMissingOrtho=false,softenOutside=true,maxSources=12000,streamPdf=null}={}){
  if(!globalThis.GeoTIFF?.fromUrl)throw new Error('GeoTIFF.js nicht geladen. Internet/CDN prüfen.');
  if(!streamPdf&&!globalThis.jspdf?.jsPDF)throw new Error('PDF-Bibliothek nicht geladen.');
  const total=printPixels(l);
  const allowGaps=mode==='luftbild'&&Boolean(allowMissingOrtho);
  let gapBlocks=0,gapPixels=0,fallbackBlocks=0,fallbackFailures=0,skippedAssets=0,paintedBlocks=0;
  if(total.blocks>12000)throw new Error(`${total.blocks} Druckbildblöcke übersteigen die begrenzte Browserkapazität. Druckmassstab oder DPI anpassen.`);
  onProgress(`Druckraster: ${total.width.toLocaleString('de-CH')} × ${total.height.toLocaleString('de-CH')} Pixel (${l.dpi} dpi) …`);
  let assets,product=choosePrintProduct(l.scale,mode,l.mapStyle);
  if(localFiles.length){
    assets=localFiles.map(file=>({file,href:'',year:0}));
    if(assets.length>maxSources)throw new Error(`Zu viele lokale Dateien (maximal ${maxSources}).`);
  }else{
    const found=await discoverPrintAssets(l.b,{mode,scale:l.scale,mapStyle:l.mapStyle,signal,onProgress,limit:maxSources});
    assets=found.assets;product=found.product;
  }
  // SWISSIMAGE consists of 1-km GeoTIFFs. Open on demand to support A0 without
  // holding hundreds of 10cm TIFF directories in browser memory simultaneously.
  const tileBounds=asset=>{
    const m=(asset.href||'').match(/_(\d{4})-(\d{4})_(?:0\.1|0\.25|2)_2056(?:[_.-]|$)/);
    if(!m)return null;
    const e=Number(m[1])*1000,n=Number(m[2])*1000;
    return {minE:e,minN:n,maxE:e+1000,maxN:n+1000};
  };
  const lazy=mode==='luftbild'&&!localFiles.length&&assets.every(a=>tileBounds(a));
  const opened=[],active=new Map(),unavailable=new Set();
  let nativeDpi=Infinity;
  const openAsset=async asset=>{
    if(signal?.aborted)throw new DOMException('Abgebrochen','AbortError');
    const tif=asset.file?await GeoTIFF.fromBlob(asset.file):await GeoTIFF.fromUrl(asset.href,{allowFullFile:false,blockSize:32768,cacheSize:64,maxRanges:0});
    const original=await tif.getImage(),nativeBounds=original.getBoundingBox();
    if(!nativeBounds?.every(Number.isFinite)||nativeBounds[0]<1800000||nativeBounds[2]>3300000||nativeBounds[1]<700000||nativeBounds[3]>1700000)
      throw new Error('GeoTIFF muss in CH1903+/LV95 (EPSG:2056) georeferenziert sein.');
    const nativeX=(nativeBounds[2]-nativeBounds[0])/original.getWidth();
    const nativeY=(nativeBounds[3]-nativeBounds[1])/original.getHeight();
    if(nativeX<=0||nativeY<=0)throw new Error('GeoTIFF besitzt ungültige Pixelauflösung.');
    // A user-supplied TIFF may depict the *wrong* national map series.
    // Check native 508dpi swisstopo pixel spacing (e.g. SMR25 = 1.25m).
    // Unlike output PDF dpi, this validates the underlying cartography.
    if(mode==='karte'||mode==='grau'){
      const expected=product.scale/20000;
      if(Math.abs(nativeX/expected-1)>.06 || Math.abs(nativeY/expected-1)>.06)
        throw new Error(`Die GeoTIFF-Quelle hat ${nativeX.toFixed(3)} × ${nativeY.toFixed(3)} m/Pixel, erwartet werden ca. ${expected} m/Pixel für Landeskarte 1:${product.scale.toLocaleString('de-CH')}. Keine fremde Kartenserie als normgerechten Druck ausgeben.`);
    }
    nativeDpi=Math.min(nativeDpi,expectedNativeDpi(l.scale,Math.max(nativeX,nativeY)));
    // Read through the COG's internal overviews. At A0/1:10k, a 0.1-m
    // original should be decoded through the ~0.4-m overview (if provided),
    // not by expanding ~25 times more native pixels than the page needs.
    let image=original,bb=nativeBounds,sourceGsd=Math.max(nativeX,nativeY);
    const requiredGsd=l.scale*.0254/l.dpi;
    if(mode==='luftbild'&&sourceGsd<requiredGsd*.7){
      try{
        const count=Math.min(await tif.getImageCount(),16);
        for(let j=1;j<count;j++){
          const candidate=await tif.getImage(j);
          if(candidate.getWidth()>=image.getWidth()||candidate.getHeight()>=image.getHeight())continue;
          let candidateBbox;
          try{candidateBbox=candidate.getBoundingBox();}catch{continue;}
          if(!candidateBbox?.every(Number.isFinite))continue;
          const pixel=Math.max((candidateBbox[2]-candidateBbox[0])/candidate.getWidth(),
            (candidateBbox[3]-candidateBbox[1])/candidate.getHeight());
          if(pixel<=sourceGsd||pixel>requiredGsd*1.01)continue;
          if(candidateBbox.some((v,k)=>Math.abs(v-nativeBounds[k])>Math.max(1,pixel*2)))continue;
          if((candidate.fileDirectory?.SamplesPerPixel??3)<3)continue;
          image=candidate;bb=candidateBbox;sourceGsd=pixel;
        }
      }catch(e){console.warn('COG-Übersichten nicht verfügbar; Originalauflösung wird verwendet:',e);}
    }
    return {image,tif,bb,bounds:sourceBounds(bb),nativeX,nativeY,sourceGsd,asset};
  };
  try{
    if(!lazy)for(let i=0;i<assets.length;i++){
      if(signal?.aborted)throw new DOMException('Abgebrochen','AbortError');
      onProgress(`Öffne Originaldaten: ${i+1} / ${assets.length} – ${product.description} …`);
      opened.push(await openAsset(assets[i]));
    }
    if(!lazy&&!opened.length)throw new Error('Keine Druckquellen geladen.');
    // Original footprints in LV95. Needed only for the tonal band in the
    // *foreign WMS fallback*, not to mask any part of the Swiss image.
    const originalFootprints=mode==='luftbild'
      ? (lazy?assets.map(a=>({href:a.href,bounds:tileBounds(a)})):opened.map(o=>({href:o.asset.href,bounds:o.bounds})))
          .filter(item=>item.bounds)
      : [];
    if(lazy)onProgress(`${assets.length} Orthofoto-Kacheln entdeckt. Sie werden platzsparend bei Bedarf geöffnet.`);
    else onProgress(`${product.description}: Originalauflösung mindestens ca. ${Math.round(nativeDpi)} effektive dpi, PDF ${l.dpi} dpi.`);
    const pdf=streamPdf||freshPdf(l);
    const chunk=512;
    const xs=Math.ceil(total.width/chunk),ys=Math.ceil(total.height/chunk);
    let count=0;
    for(let iy=0;iy<ys;iy++)for(let ix=0;ix<xs;ix++){
      if(signal?.aborted)throw new DOMException('Abgebrochen','AbortError');
      const x0=ix*chunk,y0=iy*chunk,w=Math.min(chunk,total.width-x0),h=Math.min(chunk,total.height-y0);
      const rect={minE:l.b.minE+x0/total.width*l.groundW,
        maxE:l.b.minE+(x0+w)/total.width*l.groundW,
        maxN:l.b.maxN-y0/total.height*l.groundH,
        minN:l.b.maxN-(y0+h)/total.height*l.groundH};
      let sources;
      if(lazy){
        const required=assets.filter(asset=>intersection(tileBounds(asset),rect));
        sources=[];
        for(const asset of required){
          if(unavailable.has(asset.href))continue;
          let entry=active.get(asset.href);
          if(entry){active.delete(asset.href);active.set(asset.href,entry);} // LRU
          else{
            try {entry=await openAsset(asset);}
            catch(error){
              // SWISSIMAGE STAC can still list URLs for missing TIFFs. Try
              // the official WMS for these pixels instead of aborting export.
              if(mode==='luftbild'&&isUnavailableCog(error)){
                unavailable.add(asset.href);skippedAssets++;
                console.warn('Nicht verfügbare SWISSIMAGE-Kachel; WMS-Ersatz wird versucht:',asset.href,error);
                continue;
              }
              throw error;
            }
            active.set(asset.href,entry);
          }
          if(intersection(entry.bounds,rect))sources.push(entry);
        }
        while(active.size>14){const [first,entry]=active.entries().next().value;active.delete(first);entry.tif.close?.();}
      }else sources=opened.filter(s=>intersection(s.bounds,rect));
      const coveredByTiles=verifyTileCoverage(rect,sources.map(s=>s.bb));
      let raw=createCanvas(w,h),ctx=raw.getContext('2d');
      ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
      for(const source of sources)await paintSourceBlock(ctx,source,rect,l,total,x0,y0,signal);
      // Check actual TIFF transparency as well as tile bounding boxes:
      // GeoTIFF bounds may cross the border despite having no valid pixels.
      let pixels=ctx.getImageData(0,0,w,h).data;
      let invisible=0;
      for(let p=3;p<pixels.length;p+=4)if(pixels[p]<250)invisible++;
      const needsFallback=mode==='luftbild'&&(!sources.length||!coveredByTiles||invisible>0);
      let usedFallback=false;
      if(needsFallback){
        try{
          const fallback=await fetchSwissimageFallback(rect,w,h,signal);
          const merged=createCanvas(w,h),mctx=merged.getContext('2d');
          mctx.fillStyle='#ffffff';mctx.fillRect(0,0,w,h);
          mctx.drawImage(fallback,0,0);
          if(sources.length)mctx.drawImage(raw,0,0);
          raw=merged;ctx=mctx;usedFallback=true;fallbackBlocks++;
          pixels=ctx.getImageData(0,0,w,h).data;invisible=0;
          for(let p=3;p<pixels.length;p+=4)if(pixels[p]<250)invisible++;
        }catch(err){
          fallbackFailures++;
          if(!allowGaps){
            const detail=String(err?.message||err);
            throw new Error(`SWISSIMAGE-Originaldaten fehlen bei LV95 ${Math.round(rect.minE)} / ${Math.round(rect.maxN)} (Block ${ix+1}/${xs}, ${iy+1}/${ys}). swisstopo-Auslandsergänzung nicht verfügbar: ${detail}. Für einen Druck mit weissen Datenlücken die Option im Bereich «Export» aktivieren, sonst Ausschnitt oder Massstab anpassen.`);
          }
        }
      }
      const unresolvedGaps=(!sources.length&&!usedFallback)||invisible>0||(!coveredByTiles&&!usedFallback);
      if(unresolvedGaps&&allowGaps){
        gapBlocks++;
        gapPixels+=Math.max(invisible,w*h*(sources.length||usedFallback?0:1));
        if(!sources.length&&!usedFallback){
          // The PDF page is already white. Skip this empty image block.
          count++;
          if(count%4===0||count===total.blocks){
            onProgress(`${l.dpi}-dpi-Originaldruck: ${count}/${total.blocks} Blöcke · ${fallbackBlocks} WMS-Ergänzungen · ${gapBlocks} weisse Restlücken`);
            await new Promise(resolve=>setTimeout(resolve,0));
          }
          continue;
        }
        const filled=createCanvas(w,h),fill=filled.getContext('2d');
        fill.fillStyle='#ffffff';fill.fillRect(0,0,w,h);
        fill.drawImage(raw,0,0);raw=filled;
      }
      paintedBlocks++;
      const out=colourizeBlock(raw,w,h,region,l,total,x0,y0,mode,{softenOutside});
      const pdfX=l.margin+x0/total.width*l.innerW;
      const pdfY=l.margin+y0/total.height*l.innerH;
      const pdfW=w/total.width*l.innerW,pdfH=h/total.height*l.innerH;
      if(streamPdf){
        await streamPdf.imageCanvas(out,{xMm:pdfX,yMm:pdfY,widthMm:pdfW,heightMm:pdfH},{quality:.98});
      }else if(mode==='luftbild')pdf.addImage(out.toDataURL('image/jpeg',.98),'JPEG',pdfX,pdfY,pdfW,pdfH,undefined,'NONE');
      else pdf.addImage(out.toDataURL('image/png'),'PNG',pdfX,pdfY,pdfW,pdfH);
      count++;
      if(count%4===0||count===total.blocks){
        onProgress(`${l.dpi}-dpi-Originaldruck: ${count}/${total.blocks} Blöcke · Quelle ca. ${Math.round(nativeDpi)} dpi · ${product.description}${fallbackBlocks?` · Auslandsergänzung ${fallbackBlocks}`:''}${gapBlocks?` · weisse Lücken ${gapBlocks}`:''}`);
        await new Promise(resolve=>setTimeout(resolve,0));
      }
    }
    if(allowGaps&&!paintedBlocks){
      throw new Error('Im gesamten Ausschnitt konnten keine SWISSIMAGE-Originalbilddaten oder WMS-Ergänzungen ausgegeben werden. Ein vollständig weisses Luftbild-PDF wird nicht erstellt. Kartenausschnitt oder Datenquelle ändern.');
    }
    if(streamPdf&&drawStreamOverlay)await drawStreamOverlay(streamPdf,l);
    if(!streamPdf&&drawPdfOverlay)drawPdfOverlay(pdf,l);
    if(fallbackBlocks||gapBlocks){
      const label=fallbackBlocks&&gapBlocks?'SWISSIMAGE: swisstopo-Auslandsergaenzung + weisse Restluecken':fallbackBlocks?'SWISSIMAGE: Ausland ausserhalb der Originaldaten mit swisstopo-Bilddienst ergaenzt':'SWISSIMAGE: Weisse Flaechen = fehlende Originaldaten';
      if(streamPdf&&streamPdf.drawTextMm){
        await streamPdf.drawTextMm(label,3,l.h-2.1,{sizePt:7,rgb:[120,35,35]});
      }else if(!streamPdf){
        pdf.setFont('helvetica','normal');pdf.setFontSize(7);
        pdf.setTextColor(120,35,35);pdf.text(label,3,l.h-2.1);
      }
    }
    if(!streamPdf)addAttribution(pdf,l);
    return {pdf,product,nativeDpi,blocks:total.blocks,gapBlocks,gapPixels,fallbackBlocks,fallbackFailures,skippedAssets,paintedBlocks};
  }finally{for(const entry of [...opened,...active.values()])try{entry.tif.close?.();}catch{}}
}
