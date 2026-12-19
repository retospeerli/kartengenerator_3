import {PAPER,SOURCES,RESOLUTIONS,layout,tilePlan,resolutionZoom,tileSpan,enumerateTiles,tileUrl,toPaper} from './core.mjs?v=3.16';
import {getHeightGrid,newHeightGrid,estimatedHeightTileCount} from './heights.mjs?v=3.16';
import {computeContours,svgForContours} from './contours.mjs?v=3.16';
import {choosePrintProduct,expectedNativeDpi,printPixels} from './printdata.mjs?v=3.16';
import {cartographyForScale,cartographyDescription} from './cartography.mjs?v=3.16';
import {CANTONS,searchRegions,getRegionGeometry,getAdjacentLakeGeometry,getSwissLandGeometry,resetSwissLandGeometry,fitRegion,applyGeometryPath,highlightParts,simplifyGeometryForPreview} from './regions.mjs?v=3.16';
import {createOriginalRasterPdf,colourizeBlock} from './rasterexport.mjs?v=3.16';
import {wmsGetMapUrl,printedBlockBounds} from './mapservice.mjs?v=3.16';
import {IncrementalA0Pdf,openLargePdfOutput} from './streamedpdf.mjs?v=3.16';
import {ContourBookletPdf} from './contourbook.mjs?v=3.16';
import {buildGameGrid,drawGameGridCanvas,drawGameGridPdf,drawGameGridStreaming,maskIncompleteCanvas,maskIncompletePdf,maskIncompleteStreaming,pointInFullGrid,excludedGridRects} from './grid.mjs?v=3.16';
import {calculateRoute} from './routing.mjs?v=3.16';
import {SPIELFARBEN,TRANSPORT,safeDrawing,drawingCount,drawingLength,drawGameDrawingCanvas,drawGameDrawingPdf,drawGameDrawingStreaming,findDrawingAt,drawingGridSvg} from './spiel.mjs?v=3.16';

import {renderAerialZones,foreignPreviewMask} from './luftbildzonen.mjs?v=3.16';
import {validateSmudges,SMUDGE_LIMIT,SMUDGE_DIAMETER_DEFAULT,SMUDGE_HALO,smudgesIntersect} from './verwisch.mjs?v=3.16';

const $=id=>document.getElementById(id);
const sheet=$('sheet'),canvas=$('preview'),ctx=canvas.getContext('2d');
const smudgeOverlay=$('smudgeOverlay'),smudgeCtx=smudgeOverlay.getContext('2d');
const inputs=['paper','orientation','customWidth','customHeight','east','north','scale','mapStyle','margin','dpi','interval','sampling','stroke','majorEvery','gameGridStep'];
const cache=new Map(),mapPreviewCache=new Map();let mode='karte',contourResult=null,contourLayout=null,aborter=null,renderTimer=null,working=false,selectedRegion=null;
let regionGeneration=0,regionController=null,lakeController=null,searchController=null;
function updateCountryZoneStatus(){
  const el=$('countryZoneStatus'),retry=$('retryCountryBorder');
  if(!el||!retry)return;
  const shown=mode==='luftbild'&&Boolean(selectedRegion?.geometry);
  el.hidden=!shown;
  retry.hidden=!shown||selectedRegion?.landState!=='error';
  if(!shown)return;
  const state=selectedRegion.landState||(selectedRegion.swissLandGeometry?'success':'loading');
  el.dataset.state=state;
  if(state==='success')el.textContent='DREIZONEN AKTIV: Auswahl farbig · übrige Schweiz schwarz-weiss · Ausland deutlich heller und kontrastärmer. Landesgrenze: swisstopo CH.';
  else if(state==='error')el.textContent='DREIZONEN NICHT VOLLSTÄNDIG: Schweizer Landesgrenze konnte nicht geladen werden. Die Auslandsdarstellung ist nicht aktiv. '+(selectedRegion.landError||'');
  else el.textContent='Lade Schweizer Landesgrenze für die eindeutige Trennung von Schweiz und Ausland …';
}
function requestSwissLandFor(selection){
  if(!selection||selection.swissLandGeometry)return Promise.resolve();
  selection.landState='loading';selection.landError='';updateCountryZoneStatus();
  return getSwissLandGeometry().then(land=>{
    if(selectedRegion!==selection)return;
    selection.swissLandGeometry=land;
    selection.landState='success';
    updateCountryZoneStatus();schedule(false);
  }).catch(err=>{
    if(selectedRegion===selection){
      console.warn('Amtliche Landesgrenze nicht geladen:',err);
      selection.landState='error';selection.landError=err?.message||String(err);
      updateCountryZoneStatus();
      status('Dreizonen: Landesgrenze fehlt. Siehe Gebietseinstellungen.','warning');
      schedule(false);
    }
  });
}

const MASK_LIGHTEN_ALPHA=.26;
// Screen mask: simplify complex borders without touching the full-resolution
// geometry used for PDF/COG print exports.
function previewParts(region){
  if(!region)return [];
  return highlightParts({geometry:region.previewGeometry||region.geometry,
    lakeGeometries:region.previewLakeGeometries||region.lakeGeometries||[]});
}
// Display-only viewport; it must never alter the LV95 export layout or paper scale.
let geographyLocked=false;
const view={zoom:1,x:0,y:0};
function setGeographyLock(locked){
  geographyLocked=Boolean(locked);
  const b=$('lockMap');b.setAttribute('aria-pressed',String(geographyLocked));
  b.textContent=geographyLocked?'Karte gesperrt':'Karte sperren';
  for(const panel of document.querySelectorAll('.settings-panel')){
    const title=panel.querySelector('summary h2')?.textContent||'';
    if(!/Kartentyp|Kartenausschnitt|Gebiet farbig|Format und Massstab/.test(title))continue;
    for(const control of panel.querySelectorAll('input,select,button')){
      if(control.closest('#smudgeArea'))continue; // The map is fixed, not the manual brush.
      control.disabled=geographyLocked;
    }
  }
  updateViewStatus();
}
function updateViewStatus(){
  const v=$('viewState');if(!v)return;
  v.textContent=`${geographyLocked?'Kartenausschnitt und Druckmassstab gesperrt':'Kartenausschnitt bearbeitbar'} · Bildschirmansicht ${Math.round(view.zoom*100)} %`; 
}
function clampView(){
  const cw=sheet.clientWidth,ch=sheet.clientHeight;
  const minX=Math.min(0,cw*(1-view.zoom));
  const minY=Math.min(0,ch*(1-view.zoom));
  view.x=Math.max(minX,Math.min(0,view.x));
  view.y=Math.max(minY,Math.min(0,view.y));
}
function applyView(){
  clampView();canvas.style.transform=`translate(${view.x}px,${view.y}px) scale(${view.zoom})`;
  smudgeOverlay.style.transform=canvas.style.transform;
  updateViewStatus();
}
function visualZoom(factor,clientX=null,clientY=null){
  const old=view.zoom, next=Math.max(1,Math.min(12,old*factor));
  const rect=sheet.getBoundingClientRect();
  const ax=clientX===null?rect.width/2:clientX-rect.left;
  const ay=clientY===null?rect.height/2:clientY-rect.top;
  view.x=ax-(ax-view.x)*next/old;
  view.y=ay-(ay-view.y)*next/old;
  view.zoom=next;applyView();
  schedule(false); // Request a finer WMS/WMTS preview at higher visual magnification.
}
function resetVisualView(){view.zoom=1;view.x=0;view.y=0;applyView();schedule(false);}

const abortErr=()=>new DOMException('Abgebrochen','AbortError');
let drawing={routes:[],circles:[]};
let drawTool='move',drawColor='rot',activeRouteId=null,pendingStart=null,routeAbort=null,routeBusy=false;
const drawingHistory=[];
// Independent, non-destructive LV95 brush layer. Never touches original imagery.
let smudgeStrokes=[];
try{smudgeStrokes=validateSmudges(JSON.parse(localStorage.getItem('ch-kartengenerator-ausland-verwisch-v1')||'[]'));}catch{}
let smudgeActive=false,smudgePointer=null;
let smudgePreview=null,smudgeFrame=null;
const smudgeHistory=[];
function rememberSmudges(){
  smudgeHistory.push(JSON.stringify(smudgeStrokes));
  if(smudgeHistory.length>30)smudgeHistory.shift();
}
// Separate display-only layer. No filters or imagery downloads while painting.
function redrawSmudgeOverlay(){
  smudgeFrame=null;
  smudgeCtx.setTransform(1,0,0,1,0,0);
  smudgeCtx.clearRect(0,0,smudgeOverlay.width,smudgeOverlay.height);
  const p=smudgePreview;
  if(!p||mode!=='luftbild'||p.region!==selectedRegion||!smudgeStrokes.length)return;
  const {l,mask,sx,sy,sw,sh,grid}=p;
  smudgeCtx.save();
  smudgeCtx.beginPath();smudgeCtx.rect(sx,sy,sw,sh);smudgeCtx.clip();
  smudgeCtx.fillStyle='#ff2020';
  // Paint opaque discs into a single overlay; CSS sets overall opacity to 35%.
  // Overlapping strokes therefore never darken or obscure the map.
  for(const stroke of smudgeStrokes){
    const rx=stroke.diameter/2/l.groundW*sw,ry=stroke.diameter/2/l.groundH*sh;
    smudgeCtx.beginPath();
    for(const pt of stroke.points){
      const x=sx+(pt.e-l.b.minE)/l.groundW*sw,y=sy+(l.b.maxN-pt.n)/l.groundH*sh;
      if(x+rx<sx||x-rx>sx+sw||y+ry<sy||y-ry>sy+sh)continue;
      smudgeCtx.moveTo(x+rx,y);smudgeCtx.ellipse(x,y,rx,ry,0,0,Math.PI*2);
    }
    smudgeCtx.fill();
  }
  smudgeCtx.globalCompositeOperation='destination-in';
  smudgeCtx.drawImage(mask,sx,sy);
  smudgeCtx.restore();
  const kx=smudgeOverlay.width/l.w,ky=smudgeOverlay.height/l.h;
  for(const r of excludedGridRects(l,grid))smudgeCtx.clearRect(r.x*kx,r.y*ky,r.w*kx,r.h*ky);
}
function queueSmudgeOverlay(){
  if(smudgeFrame===null)smudgeFrame=requestAnimationFrame(redrawSmudgeOverlay);
}
function updateSmudgePreview(l,grid){
  if(smudgeOverlay.width!==canvas.width)smudgeOverlay.width=canvas.width;
  if(smudgeOverlay.height!==canvas.height)smudgeOverlay.height=canvas.height;
  if(mode!=='luftbild'||!selectedRegion?.swissLandGeometry){
    smudgePreview=null;redrawSmudgeOverlay();return;
  }
  const sx=Math.round(canvas.width*l.margin/l.w),sy=Math.round(canvas.height*l.margin/l.h);
  const sw=Math.max(1,Math.round(canvas.width*l.innerW/l.w)),sh=Math.max(1,Math.round(canvas.height*l.innerH/l.h));
  const prev=smudgePreview;
  const same=prev&&prev.region===selectedRegion&&prev.sw===sw&&prev.sh===sh&&
    prev.l.b.minE===l.b.minE&&prev.l.b.maxE===l.b.maxE&&prev.l.b.minN===l.b.minN&&prev.l.b.maxN===l.b.maxN;
  const mask=same?prev.mask:foreignPreviewMask(sw,sh,selectedRegion,selectedRegion.swissLandGeometry,l,{width:sw,height:sh});
  smudgePreview={region:selectedRegion,l,grid,mask,sx,sy,sw,sh};
  redrawSmudgeOverlay();
}
const smudgePointCount=()=>smudgeStrokes.reduce((sum,s)=>sum+s.points.length,0);
function persistSmudges(){try{localStorage.setItem('ch-kartengenerator-ausland-verwisch-v1',JSON.stringify(smudgeStrokes));}catch{}}
function syncSmudgeUI(){
  updateCountryZoneStatus();
  const enabled=mode==='luftbild'&&Boolean(selectedRegion?.geometry);
  const ready=enabled&&Boolean(selectedRegion.swissLandGeometry);
  $('smudgeArea').hidden=!enabled;
  $('smudgeTool').disabled=!ready;
  $('smudgeUndo').disabled=!smudgeHistory.length&&!smudgeStrokes.length;
  $('smudgeClear').disabled=!smudgeStrokes.length;
  if(!ready&&smudgeActive){smudgeActive=false;smudgePointer=null;}
  $('smudgeTool').setAttribute('aria-pressed',String(smudgeActive));
  $('smudgeTool').textContent=smudgeActive?'Verwischen beenden':'Verwisch-Pinsel einschalten';
  sheet.classList.toggle('tool-smudge',smudgeActive);
  smudgeOverlay.hidden=!ready;
  if(enabled&&!ready)$('smudgeStatus').textContent='Amtliche Schweizer Landesgrenze wird geladen. Bis dahin bleibt der Pinsel gesperrt.';
  else if(!smudgePointer)$('smudgeStatus').textContent=`${smudgePointCount()} Pinselpunkt(e) in ${smudgeStrokes.length} Strich(en). ${smudgeActive?'Im Ausland klicken und ziehen. Rot = nur Markierung. Esc beendet den Pinsel.':'Rot markiert – Verwischung erst beim PDF-Export.'}`;
}
function setSmudgeActive(active){
  if(active&&!(mode==='luftbild'&&selectedRegion?.swissLandGeometry))return;
  if(!active)finishSmudge();
  smudgeActive=Boolean(active);
  if(smudgeActive){
    endRouteEditing();drawTool='move';sheet.classList.remove('tool-route','tool-circle','tool-erase');
    document.querySelectorAll('[data-drawtool]').forEach(button=>button.classList.toggle('active',button.dataset.drawtool==='move'));
    setGeographyLock(true);
  }
  smudgePointer=null;syncSmudgeUI();schedule(false);
}
function smudgePointFromEvent(e){
  if(!selectedRegion?.swissLandGeometry||mode!=='luftbild')return null;
  const b=canvas.getBoundingClientRect(),l=layout(cfg());
  const x=(e.clientX-b.left)/b.width*l.w,y=(e.clientY-b.top)/b.height*l.h;
  if(x<l.margin||x>l.margin+l.innerW||y<l.margin||y>l.margin+l.innerH)return null;
  const pt={e:l.b.minE+(x-l.margin)*l.scale/1000,n:l.b.maxN-(y-l.margin)*l.scale/1000};
  if(!pointInFullGrid(l,currentGameGrid(l),pt.e,pt.n))return null;
  // Hit-test the exact same LV95 polygon mask that protects the export.
  const p=smudgePreview;
  if(!p||p.region!==selectedRegion||p.l.b.minE!==l.b.minE||p.l.b.maxN!==l.b.maxN||p.l.scale!==l.scale)return null;
  const px=Math.min(p.sw-1,Math.floor((pt.e-l.b.minE)/l.groundW*p.sw));
  const py=Math.min(p.sh-1,Math.floor((l.b.maxN-pt.n)/l.groundH*p.sh));
  if(px<0||py<0||!p.mask.getContext('2d').getImageData(px,py,1,1).data[3])return null;
  return pt;
}
function eraseSmudgeAt(pt){
  const radius=Math.max(25,Math.min(2000,Number($('smudgeDiameter').value)||SMUDGE_DIAMETER_DEFAULT))/2;
  let removed=0;
  for(const stroke of smudgeStrokes){
    const before=stroke.points.length;
    stroke.points=stroke.points.filter(p=>Math.hypot(p.e-pt.e,p.n-pt.n)>radius);
    removed+=before-stroke.points.length;
  }
  if(removed){
    smudgeStrokes=smudgeStrokes.filter(s=>s.points.length);
    $('smudgeStatus').textContent=`${removed} Verwischpunkt(e) entfernt.`;
    queueSmudgeOverlay();
  }
}
function startSmudge(e){
  if(working||!smudgeActive||e.button!==0||e.shiftKey)return false;
  const point=smudgePointFromEvent(e);
  if(!point){$('smudgeStatus').textContent='Der Pinsel arbeitet ausschliesslich im Ausland – nicht in der Schweiz.';return true;}
  if($('smudgeErase').checked){
    rememberSmudges();smudgePointer={id:e.pointerId,erase:true,last:point};eraseSmudgeAt(point);
    canvas.setPointerCapture(e.pointerId);e.preventDefault();return true;
  }
  if(smudgePointCount()>=SMUDGE_LIMIT||smudgeStrokes.length>=200){$('smudgeStatus').textContent='Pinselgrenze erreicht. Ältere Striche entfernen.';return true;}
  const diameter=Math.max(25,Math.min(2000,Number($('smudgeDiameter').value)||SMUDGE_DIAMETER_DEFAULT));
  const strength=Math.max(.05,Math.min(1,(Number($('smudgeStrength').value)||75)/100));
  const softness=Math.max(.1,Math.min(1,(Number($('smudgeSoftness').value)||80)/100));
  const stroke={id:drawId(),diameter,strength,softness,points:[point]};
  rememberSmudges();smudgeStrokes.push(stroke);smudgePointer={id:e.pointerId,stroke,last:point};
  canvas.setPointerCapture(e.pointerId);e.preventDefault();
  queueSmudgeOverlay();return true;
}
function continueSmudge(e){
  if(!smudgePointer||smudgePointer.id!==e.pointerId)return false;
  const next=smudgePointFromEvent(e);
  if(!next){smudgePointer.last=null;return true;}
  const last=smudgePointer.last||next;
  if(smudgePointer.erase){
    const spacing=Math.max(8,(Number($('smudgeDiameter').value)||350)/4);
    const steps=Math.min(SMUDGE_LIMIT,Math.max(1,Math.ceil(Math.hypot(next.e-last.e,next.n-last.n)/spacing)));
    for(let j=1;j<=steps;j++)eraseSmudgeAt({e:last.e+(next.e-last.e)*j/steps,n:last.n+(next.n-last.n)*j/steps});
    smudgePointer.last=next;return true;
  }
  const stroke=smudgePointer.stroke;
  const distance=Math.hypot(next.e-last.e,next.n-last.n),spacing=Math.max(6,stroke.diameter/4);
  if(smudgePointer.last&&distance<spacing)return true;
  const steps=Math.max(1,Math.ceil(distance/spacing));
  for(let j=1;j<=steps;j++){
    if(smudgePointCount()>=SMUDGE_LIMIT)break;
    const step=j/steps;
    stroke.points.push({e:last.e+(next.e-last.e)*step,n:last.n+(next.n-last.n)*step});
  }
  smudgePointer.last=next;
  queueSmudgeOverlay();return true;
}
function finishSmudge(){
  if(!smudgePointer)return;
  smudgePointer=null;persistSmudges();syncSmudgeUI();queueSmudgeOverlay();
}
try{const loaded=localStorage.getItem('ch-kartengenerator-spielfeld-v3.6');if(loaded)drawing=safeDrawing(JSON.parse(loaded));}catch{}
const drawId=()=>globalThis.crypto?.randomUUID?.()||`${Date.now()}_${Math.random().toString(36).slice(2,9)}`;
function saveDrawingState(){try{localStorage.setItem('ch-kartengenerator-spielfeld-v3.6',JSON.stringify(drawing));}catch{}}
function rememberDrawing(){drawingHistory.push(JSON.stringify(drawing));if(drawingHistory.length>45)drawingHistory.shift();}
function endRouteEditing(){routeAbort?.abort();routeAbort=null;routeBusy=false;pendingStart=null;activeRouteId=null;}
function drawingDescription(message){$('drawingStatus').textContent=message;}
function refreshDrawingItems(){
  const panel=$('drawingItems');panel.replaceChildren();
  for(const [idx,route] of drawing.routes.entries()){
    const item=document.createElement('div');item.className='drawing-item';
    const label=document.createElement('span');const distance=route.legs.reduce((a,l)=>a+(Number(l.distance)||0),0);
    label.textContent=`${idx+1}. ${TRANSPORT[route.mode]} · ${route.legs.length} Etappe(n) · ${(distance/1000).toFixed(2)} km`;
    const btn=document.createElement('button');btn.type='button';btn.textContent='Löschen';
    btn.addEventListener('click',()=>{if(routeBusy)return;rememberDrawing();drawing.routes=drawing.routes.filter(r=>r.id!==route.id);if(activeRouteId===route.id)endRouteEditing();commitDrawing();drawingDescription('Gesamte Route gelöscht.');});
    item.append(label,btn);panel.append(item);
  }
  if(drawing.circles.length){const item=document.createElement('div');item.className='drawing-item';item.textContent=`${drawing.circles.length} Spielfigur(en) · jeweils Ø 12 mm`;panel.append(item);}
  $('drawingUndo').disabled=!drawingHistory.length&&!pendingStart;
  $('drawingClear').disabled=!drawingCount(drawing);
}
function commitDrawing(){saveDrawingState();refreshDrawingItems();schedule(false);}
function activateDrawTool(tool){
  if(!['move','route','circle','erase'].includes(tool))return;
  if(smudgeActive){finishSmudge();smudgeActive=false;syncSmudgeUI();}
  endRouteEditing();drawTool=tool;
  if(tool!=='move')setGeographyLock(true);
  sheet.classList.remove('tool-route','tool-circle','tool-erase');if(tool!=='move')sheet.classList.add('tool-'+tool);
  document.querySelectorAll('[data-drawtool]').forEach(button=>button.classList.toggle('active',button.dataset.drawtool===tool));
  const hints={move:'Karte ziehen oder zoomen. Bereits gezeichnete Wege und Spielfiguren bleiben erhalten.',
    route:'Startpunkt auf der Karte anklicken, danach Zwischenziele für weitere Etappen. Esc beendet die Route.',
    circle:'Auf die Karte klicken, um eine weisse Spielfigur mit schwarzem Rand und Ø 12 mm zu setzen.',
    erase:'Auf eine Linie klicken: Alle Etappen dieser Route werden gelöscht. Spielfiguren lassen sich ebenfalls löschen.'};
  drawingDescription(hints[tool]);schedule(false);
}
async function routeClick(clicked){
  if(routeBusy)return;
  if(!pendingStart){pendingStart=clicked;drawingDescription('Startpunkt gesetzt. Nächstes Ziel anklicken – die kürzeste erlaubte Strecke wird berechnet.');schedule(false);return;}
  if(Math.hypot(clicked.e-pendingStart.e,clicked.n-pendingStart.n)<3){drawingDescription('Start und Ziel liegen zu nahe beieinander.');return;}
  const from=pendingStart,transport=$('transportMode').value;
  routeBusy=true;routeAbort=new AbortController();const signal=routeAbort.signal;
  drawingDescription(`Suche ${TRANSPORT[transport]}-Verbindung im Streckennetz …`);
  try{
    const leg=await calculateRoute(from,clicked,transport,{signal});
    if(signal.aborted||drawTool!=='route'||$('transportMode').value!==transport)return;
    rememberDrawing();
    let group=drawing.routes.find(r=>r.id===activeRouteId);
    if(!group){group={id:drawId(),mode:transport,color:drawColor,legs:[]};drawing.routes.push(group);activeRouteId=group.id;}
    group.legs.push(leg);pendingStart=clicked;
    commitDrawing();
    drawingDescription(`Etappe ${group.legs.length} fertig · ${(leg.distance/1000).toFixed(2)} km · ${leg.source}. Weiteres Ziel anklicken oder Esc zum Beenden.`);
  }catch(err){if(err.name!=='AbortError'){drawingDescription(`Keine Route gezeichnet: ${errorText(err)} Bitte einen anderen Zielpunkt wählen.`);status('Routing: '+errorText(err),'error');}}
  finally{routeBusy=false;routeAbort=null;schedule(false);}
}
function drawingClick(event){
  if(smudgeActive)return;
  if(working||drawTool==='move'||routeBusy||event.shiftKey||event.button===1)return;
  const rect=canvas.getBoundingClientRect(),l=layout(cfg());
  const x=(event.clientX-rect.left)/rect.width*l.w,y=(event.clientY-rect.top)/rect.height*l.h;
  if(x<l.margin||x>l.margin+l.innerW||y<l.margin||y>l.margin+l.innerH)return;
  const pt={e:l.b.minE+(x-l.margin)*l.scale/1000,n:l.b.maxN-(y-l.margin)*l.scale/1000};
  const grid=currentGameGrid(l);
  if(!pointInFullGrid(l,grid,pt.e,pt.n)){drawingDescription('Ausserhalb des Spielfelds: nur vollständige Kacheln können bearbeitet werden.');return;}
  if(drawTool==='route'){void routeClick(pt);return;}
  if(drawTool==='circle'){
    rememberDrawing();drawing.circles.push({id:drawId(),...pt});commitDrawing();drawingDescription(`Spielfigur gesetzt (Ø 12 mm). Insgesamt ${drawing.circles.length}.`);return;
  }
  if(drawTool==='erase'){
    const found=findDrawingAt(l,drawing,pt.e,pt.n);
    if(!found){drawingDescription('Keine Route oder Spielfigur an dieser Position gefunden.');return;}
    rememberDrawing();
    if(found.type==='route'){const [removed]=drawing.routes.splice(found.index,1);if(activeRouteId===removed.id)endRouteEditing();drawingDescription('Route mit sämtlichen Etappen entfernt.');}
    else{drawing.circles.splice(found.index,1);drawingDescription('Spielfigur entfernt.');}
    commitDrawing();
  }
}
function overlayPdf(pdf,l){
  const grid=currentGameGrid(l);
  if(grid?.fullCellsOnly){
    drawGameDrawingPdf(pdf,l,drawing);
    maskIncompletePdf(pdf,l,grid);
    drawGameGridPdf(pdf,l,grid);
  }else{
    if(grid)drawGameGridPdf(pdf,l,grid);
    drawGameDrawingPdf(pdf,l,drawing);
  }
}
async function overlayStream(pdf,l){
  const grid=currentGameGrid(l);
  if(grid?.fullCellsOnly){
    await drawGameDrawingStreaming(pdf,l,drawing);
    await maskIncompleteStreaming(pdf,l,grid);
    await drawGameGridStreaming(pdf,l,grid);
  }else{
    if(grid)await drawGameGridStreaming(pdf,l,grid);
    await drawGameDrawingStreaming(pdf,l,drawing);
  }
  if(drawing.routes.length)await pdf.drawTextMm('(c) OpenStreetMap-Mitwirkende',5,l.h-2.1,{sizePt:7,rgb:[45,61,84]});
}

function cfg(){return {
  source:mode==='kontur'?'grau':mode,
  paper:$('paper').value,
  orientation:$('paper').value==='Benutzerdefiniert'
    ?(Number($('customWidth').value)>Number($('customHeight').value)?'quer':'hoch')
    :$('orientation').value,
  customWidth:$('customWidth').value===''?NaN:Number($('customWidth').value),
  customHeight:$('customHeight').value===''?NaN:Number($('customHeight').value),
  e:Number($('east').value),n:Number($('north').value),scale:Number($('scale').value),
  mapStyle:$('mapStyle').value,
  margin:Number($('margin').value),dpi:Number($('dpi').value),
  gameGridEnabled:$('gameGridEnabled').checked,
  gameGridStep:Number($('gameGridStep').value),
  gameGridFullCells:$('gameGridFullCells').checked
};}
function syncPaperFields(){
  const custom=$('paper').value==='Benutzerdefiniert';
  $('customPaperArea').hidden=!custom;
  $('orientationField').hidden=custom;
  $('orientation').disabled=custom;
}
function status(s,type=''){$('messages').textContent=s;$('messages').className='messages '+type;}
function errorText(e){return e?.name==='AbortError'?'Abgebrochen.':(e?.message||String(e));}
function format(n,d=0){return Number(n).toLocaleString('de-CH',{maximumFractionDigits:d});}
function setMode(m){
  if(working)return;
  mode=m;document.querySelectorAll('.mode').forEach(b=>b.classList.toggle('active',b.dataset.mode===m));
  $('contourSettings').hidden=m!=='kontur';$('contourExports').hidden=!contourResult||m!=='kontur';
  $('rasterExportOptions').hidden=m==='kontur';
  syncAllowMissingOrtho();
  updateContourPdfLabel();
  schedule();
}
function syncAllowMissingOrtho(){
  const eligible=mode==='luftbild'&&$('exportSource').value==='original';
  $('allowMissingOrthoArea').hidden=!eligible;
  $('allowMissingOrtho').disabled=!eligible;
  if(eligible && !$('allowMissingOrtho').dataset.touched){ $('allowMissingOrtho').checked=true; }
}
function updateContourPdfLabel(){
  $('pdfButton').textContent=mode==='kontur'
    ? ($('contourBooklet').checked?'Höhenlinien-Büchlein als PDF herunterladen':'Höhenlinien-PDF erstellen')
    : 'Druck-PDF erstellen';
}
function invalidateContours(){contourResult=null;contourLayout=null;$('contourExports').hidden=true;}
function syncScaleChips(){document.querySelectorAll('#scales button').forEach(b=>b.classList.toggle('picked',Number(b.dataset.scale)===Number($('scale').value)));}
function resizeSheet(l){
  const stage=document.querySelector('.paper-stage'), maxW=Math.max(80,stage.clientWidth-40),maxH=Math.max(80,stage.clientHeight-40);
  const k=Math.min(maxW/l.w,maxH/l.h),cw=Math.round(l.w*k),ch=Math.round(l.h*k);
  sheet.style.width=cw+'px';sheet.style.height=ch+'px';
  const dpr=Math.min(window.devicePixelRatio||1,2);
  const detail=Math.min(view.zoom,3);
  canvas.width=Math.round(cw*dpr*detail);canvas.height=Math.round(ch*dpr*detail);
  ctx.setTransform(canvas.width/l.w,0,0,canvas.height/l.h,0,0);
  applyView();
  return {cw,ch};
}
function renderFrame(l){
  ctx.clearRect(0,0,l.w,l.h);ctx.fillStyle='white';ctx.fillRect(0,0,l.w,l.h);
  ctx.save();ctx.beginPath();ctx.rect(l.margin,l.margin,l.innerW,l.innerH);ctx.clip();
}
function finishFrame(l){
  ctx.restore();
  if(l.margin>0){ctx.strokeStyle='#d7dce5';ctx.lineWidth=.15;ctx.strokeRect(l.margin,l.margin,l.innerW,l.innerH);}
}
function currentGameGrid(l){
  return buildGameGrid(l,cfg().gameGridEnabled,cfg().gameGridStep,cfg().gameGridFullCells);
}
function drawContours(l,result){
  ctx.strokeStyle='#243a50';ctx.lineCap='round';ctx.lineJoin='round';
  let i=0;
  for(const lev of result.levels){
    const major=Number($('majorEvery').value),it=Number($('interval').value);
    ctx.lineWidth=(major&&Math.abs(lev.height/(major*it)-Math.round(lev.height/(major*it)))<1e-8)?0.20:0.14;
    for(const path of lev.paths){
      ctx.beginPath();for(let j=0;j<path.length;j++){
        const [x,y]=toPaper(l,path[j][0],path[j][1]);if(!j)ctx.moveTo(x,y);else ctx.lineTo(x,y);
      }ctx.stroke();
    }i++;
  }
}
function previewTileZoom(l){
  // Grid resolution needed for screen display (source pixels per CSS preview pixel).
  const perCssPx=l.groundW/(l.innerW*sheet.clientWidth/l.w*view.zoom);
  const z=resolutionZoom(perCssPx,mode);
  for(let i=z;i>=14;i--){if(RESOLUTIONS[i]!=null&&enumerateTiles(l.b,i).length<=125)return i;}
  return 14;
}
function previewTile(key,url){
  if(cache.has(key))return cache.get(key);
  const o={state:'loading',img:null};cache.set(key,o);
  const img=new Image();img.crossOrigin='anonymous';img.decoding='async';
  img.onload=()=>{o.state='ready';o.img=img;if(!renderTimer)schedule(false);};
  img.onerror=()=>{o.state='error';if(!renderTimer)schedule(false);};
  img.src=url;
  if(cache.size>450){for(const [k,v] of cache){if(v.state!=='loading'){cache.delete(k);break;}}}
  return o;
}
function getWmsPreview(l,style){
  // One exact GetMap, not an arbitrary WMTS zoom that may not exist for this map.
  const width=Math.max(1,Math.round(canvas.width*l.innerW/l.w));
  const height=Math.max(1,Math.round(canvas.height*l.innerH/l.h));
  const key=[style.wmts,...[l.b.minE,l.b.minN,l.b.maxE,l.b.maxN].map(v=>v.toFixed(3)),width,height].join(':');
  let entry=mapPreviewCache.get(key);
  if(entry)return entry;
  entry={state:'loading',img:null,width,height};mapPreviewCache.set(key,entry);
  const img=new Image();img.crossOrigin='anonymous';img.decoding='async';
  img.onload=()=>{entry.state='ready';entry.img=img;schedule(false);};
  let usePng=false;
  img.onerror=()=>{
    if(!usePng){
      usePng=true;img.src=wmsGetMapUrl(style.wmts,l.b,width,height,'image/png');return;
    }
    entry.state='error';schedule(false);
  };
  img.src=wmsGetMapUrl(style.wmts,l.b,width,height);
  if(mapPreviewCache.size>12){
    for(const [k,v] of mapPreviewCache)if(v.state!=='loading'&&k!==key){mapPreviewCache.delete(k);break;}
  }
  return entry;
}
function drawWmsPreview(l,style){
  const entry=getWmsPreview(l,style);
  $('tileText').textContent=`WMS-Vorschau: ${entry.state==='ready'?'geladen':entry.state==='error'?'Fehler beim Kartenabruf':'lädt …'} · ${style.label} · ${entry.width} × ${entry.height} Pixel`;
  if(entry.state==='error'){
    ctx.fillStyle='#f0f2f5';ctx.fillRect(l.margin,l.margin,l.innerW,l.innerH);
    status(`Die Karte ${style.label} konnte per WMS nicht geladen werden. Netzwerk oder wms.geo.admin.ch prüfen.`, 'error');
    return;
  }
  if(entry.state!=='ready'){
    ctx.fillStyle='#f0f2f5';ctx.fillRect(l.margin,l.margin,l.innerW,l.innerH);
    return;
  }
  const showGrey=mode==='grau'||Boolean(selectedRegion);
  if(showGrey){
    ctx.filter='grayscale(1)';
    ctx.drawImage(entry.img,l.margin,l.margin,l.innerW,l.innerH);
    ctx.filter='none';
    if(selectedRegion&&mode!=='grau'){
      ctx.fillStyle=`rgba(255,255,255,${MASK_LIGHTEN_ALPHA})`;
      ctx.fillRect(l.margin,l.margin,l.innerW,l.innerH);
    }
  }else ctx.drawImage(entry.img,l.margin,l.margin,l.innerW,l.innerH);
  if(selectedRegion&&mode!=='grau'){
    for(const geometry of previewParts(selectedRegion)){
      ctx.save();
      applyGeometryPath(ctx,geometry,(e,n)=>toPaper(l,e,n));
      ctx.clip('evenodd');ctx.drawImage(entry.img,l.margin,l.margin,l.innerW,l.innerH);
      ctx.restore();
    }
  }
}
function draw(){
  renderTimer=null;
  let l,plan;
  try {l=layout(cfg());plan=mode==='luftbild'?tilePlan(cfg()):null;}
  catch(e){smudgePreview=null;redrawSmudgeOverlay();status(errorText(e),'error');$('cartographyInfo').textContent=errorText(e);$('quality').textContent='Keine massstabsgetreue Landeskarten-Ausgabe möglich.';return;}
  const style=(mode==='karte'||mode==='grau')?cartographyForScale(l.scale,l.mapStyle):null;
  $('cartographyInfo').hidden=!style;
  if(style){
    $('cartographyInfo').textContent=cartographyDescription(style);
    $('cartographyInfo').classList.toggle('scale-warning',!style.exact);
  }
  resizeSheet(l);renderFrame(l);
  if(mode==='kontur'){
    ctx.fillStyle='#fff';ctx.fillRect(l.margin,l.margin,l.innerW,l.innerH);
    if(contourResult&&contourLayout?.b.minE===l.b.minE&&contourLayout?.b.maxN===l.b.maxN&&contourLayout?.scale===l.scale)drawContours(l,contourResult);
    else {
      ctx.fillStyle='#71829a';ctx.textAlign='center';ctx.font='4px system-ui,sans-serif';
      ctx.fillText('Höhenlinien berechnen',l.w/2,l.h/2);
    }
  }else if(style){
    drawWmsPreview(l,style);
  }else{
    const z=previewTileZoom(l),span=tileSpan(z),tiles=enumerateTiles(l.b,z),size=span*1000/l.scale;
    let missing=0,loaded=0;
    ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
    for(const tile of tiles){
      const [x,y]=toPaper(l,tile.minE,tile.maxN),k=`${mode}:${style?.wmts||SOURCES[mode].id}:${z}:${tile.x}:${tile.y}`;
      const entry=previewTile(k,tileUrl(mode,z,tile.x,tile.y,l.scale,l.mapStyle));
      if(entry.state==='ready') {
        if((selectedRegion && mode!=='grau' && mode!=='luftbild') || mode==='grau'){
          ctx.filter='grayscale(1)';
          ctx.drawImage(entry.img,x-.003,y-.003,size+.006,size+.006);
          ctx.filter='none';
          if(mode!=='grau'){
            ctx.fillStyle=`rgba(255,255,255,${MASK_LIGHTEN_ALPHA})`;
            ctx.fillRect(x-.003,y-.003,size+.006,size+.006);
          }
        }else ctx.drawImage(entry.img,x-.003,y-.003,size+.006,size+.006);
        ctx.filter='none';loaded++;}
      else {missing++;ctx.fillStyle='#eaf0f6';ctx.fillRect(x,y,size,size);}
    }
    if(selectedRegion && mode!=='grau' && mode!=='luftbild'){
      // Each feature is a SEPARATE clipping pass: do not combine municipality
      // and lakes with evenodd, because overlapping polygons would cancel.
      for(const geometry of previewParts(selectedRegion)){
        ctx.save();
        applyGeometryPath(ctx,geometry,(e,n)=>toPaper(l,e,n));
        ctx.clip('evenodd');
        for(const tile of tiles){
          const [x,y]=toPaper(l,tile.minE,tile.maxN),entry=cache.get(`${mode}:${style?.wmts||SOURCES[mode].id}:${z}:${tile.x}:${tile.y}`);
          if(entry?.state==='ready')ctx.drawImage(entry.img,x-.003,y-.003,size+.006,size+.006);
        }
        ctx.restore();
      }
    }
    if(missing&&missing===tiles.length&&tiles.every(t=>cache.get(`${mode}:${style?.wmts||SOURCES[mode].id}:${z}:${t.x}:${t.y}`)?.state==='error'))status('WMTS-Vorschau konnte nicht geladen werden. Internetzugang oder Zugriff auf swisstopo prüfen.','error');
    $('tileText').textContent=`WMTS: ${loaded}/${tiles.length} Kacheln · ${style?.label||'SWISSIMAGE'} · Zoom ${z}`;
  }
  if(mode==='luftbild'&&selectedRegion){
    // Apply the full selected municipality/canton mask once over the assembled
    // image; do NOT apply grayscale tile by tile and accidentally erase colours.
    const sx=Math.round(canvas.width*l.margin/l.w),sy=Math.round(canvas.height*l.margin/l.h);
    const sw=Math.max(1,Math.round(canvas.width*l.innerW/l.w));
    const sh=Math.max(1,Math.round(canvas.height*l.innerH/l.h));
    const raw=document.createElement('canvas');raw.width=sw;raw.height=sh;
    raw.getContext('2d').drawImage(canvas,sx,sy,sw,sh,0,0,sw,sh);
    // Use the complete official polygons, not simplified preview boundaries.
    // Preview never runs the blur; red brush markings are an independent layer.
    const result=renderAerialZones(raw,sw,sh,selectedRegion,selectedRegion.swissLandGeometry,l,{width:sw,height:sh});
    ctx.drawImage(result,l.margin,l.margin,l.innerW,l.innerH);
  }
  finishFrame(l);
  let gameGrid=null,gridError=null;
  try{gameGrid=currentGameGrid(l);}catch(err){gridError=errorText(err);$('gameGridInfo').textContent=gridError;}
  if(gameGrid?.fullCellsOnly){
    drawGameDrawingCanvas(ctx,l,drawing,{pending:drawTool==='route'?pendingStart:null});
    maskIncompleteCanvas(ctx,l,gameGrid);
    drawGameGridCanvas(ctx,l,gameGrid);
  }else{
    if(gameGrid)drawGameGridCanvas(ctx,l,gameGrid);
    drawGameDrawingCanvas(ctx,l,drawing,{pending:drawTool==='route'?pendingStart:null});
  }
  if(gameGrid?.fullCellsOnly){
    $('gameGridInfo').textContent=gameGrid.empty
      ?'Kein vollständiges Rasterfeld im Ausschnitt! Kleinere Rasterweite oder grösseren Kartenausschnitt wählen.'
      :`${gameGrid.cols.length} ganze Spalten × ${gameGrid.rows.length} ganze Zeilen = ${gameGrid.cols.length*gameGrid.rows.length} vollständige Felder. Abgeschnittene Kacheln sind weiss ausgeblendet.`;
  }else if(!gridError)$('gameGridInfo').textContent='Aus: Randfelder werden wie bisher angezeigt.';
  updateSmudgePreview(l,gameGrid);
  document.querySelector('.map-credit').textContent=drawing.routes.length?'© swisstopo · Routing: © OpenStreetMap-Mitwirkende':'© swisstopo';
  const n=mode==='kontur'?'Höhenlinien – swissALTI³D':SOURCES[mode].label;
  $('extentText').textContent=`${(l.groundW/1000).toFixed(2)} × ${(l.groundH/1000).toFixed(2)} km Gelände`;
  $('detailText').textContent=`Zentrum: ${format(l.e)} / ${format(l.n)} · ${n}`;
  $('paperText').textContent=`${cfg().paper==='Benutzerdefiniert'?`Benutzerdefiniert ${format(l.w,1)} × ${format(l.h,1)} mm`:cfg().paper+' '+(cfg().orientation==='quer'?'quer':'hoch')} · 1:${format(l.scale)}`;
  if(mode==='kontur'){
    try{let h=newHeightGrid(l.b,Number($('sampling').value));$('tileText').textContent=`Raster: ${format(h.nx)} × ${format(h.ny)} · ${format(h.nx*h.ny)} Werte · ca. ${format(estimatedHeightTileCount(l.b))} Höhenkacheln (2 m)`;}
    catch(e){$('tileText').textContent=e.message;}
    $('quality').textContent=`Vektor-PDF und SVG: exakt 1:${format(l.scale)} bei 100 % Druck. Höhenraster aus swissALTI³D (2 m Quelldaten).`;
  }else{
    const target=printPixels(l),p=choosePrintProduct(l.scale,mode,l.mapStyle),expected=expectedNativeDpi(l.scale,p.expectedGsd);
    if($('exportSource').value==='original'){
      $('quality').textContent=`${style?style.label+' · ':''}${mode==='luftbild'?'SWISSIMAGE-Streaming-PDF (A0-fähig)':'Originaldruck'}: ${l.dpi} dpi · ${format(target.width)} × ${format(target.height)} Pixel · ${format(target.blocks)} Blöcke. Quelle: ${p.description}. Erwartete Quellauflösung: ${format(expected)} dpi${mode==='luftbild'?' (SWISSIMAGE je nach Gebiet)':''}. ${expected+1<l.dpi?'Achtung: Quellendetails unter Druck-DPI, keine künstlichen Details!':''}${mode==='luftbild'&&$('allowMissingOrtho').checked?' · Hinweis: Fehlende SWISSIMAGE-Originaldaten werden zuerst mit dem swisstopo-Bilddienst ergänzt, verbleibende Restlücken nötigenfalls weiss markiert.':''}`;
    }else if(style) $('quality').textContent=`${style.label} · WMS-Schnelldruck: ${l.dpi} dpi als PDF-Ausgaberaster. Kein Original-COG: WMS-Kartenbilder ersetzen die originalen 508-dpi-Druckdaten NICHT.`;
    else {const effective=plan.actualDpi,limit=plan.tiles.length>3200;
      $('quality').textContent=`WMTS-Schnelldruck: ${l.dpi} dpi PDF-Ziel · WMTS-Raster: ${plan.resolution} m/Pixel (≈ ${format(effective)} Quellen-dpi) · ${format(plan.tiles.length)} Kacheln${limit?' · zu viele für Browser':''}. Die WMTS-Bilder ersetzen die originalen Druckdaten NICHT.`;}
  }
}
function schedule(debounce=true){
  syncSmudgeUI();
  if(renderTimer)clearTimeout(renderTimer);renderTimer=setTimeout(draw,debounce?90:60);
  syncScaleChips();
}
async function searchPlace(){
  const q=$('searchText').value.trim();if(!q)return;
  status('Suche Ort …');$('searchResults').hidden=true;
  try{
    const url='https://api3.geo.admin.ch/rest/services/ech/SearchServer?type=locations&sr=2056&limit=8&searchText='+encodeURIComponent(q);
    const r=await fetch(url);if(!r.ok)throw new Error('Suchdienst HTTP '+r.status);
    const j=await r.json();const items=(j.results||[]).filter(x=>Number.isFinite(+x.attrs?.x)&&Number.isFinite(+x.attrs?.y));
    const div=$('searchResults');div.replaceChildren();
    if(!items.length){status('Keine Treffer. LV95-Koordinaten können auch direkt eingegeben werden.');return;}
    for(const item of items){
      const b=document.createElement('button');const raw=item.attrs.label||item.attrs.detail||'Ort';
      b.textContent=raw.replace(/<[^>]*>/g,'');
      b.addEventListener('click',()=>{
        // The SearchServer historical attrs order is x=N, y=E, even with sr=2056.
        let e=Number(item.attrs.y),n=Number(item.attrs.x);
        if(e<1800000||n>1700000){e=Number(item.attrs.x);n=Number(item.attrs.y);}
        $('east').value=Math.round(e);$('north').value=Math.round(n);
        invalidateContours();div.hidden=true;schedule();status(`Zentrum gesetzt: ${format(e)} / ${format(n)}.`);
      });div.appendChild(b);
    }
    div.hidden=false;status(`${items.length} Ortsvorschläge.`);
  }catch(e){status('Ortssuche fehlgeschlagen: '+errorText(e),'error');}
}
function freshPdf(l){
  const jsPDF=globalThis.jspdf?.jsPDF;if(!jsPDF)throw new Error('jsPDF nicht geladen. CDN/Internet prüfen.');
  const pdf=new jsPDF({unit:'mm',format:[l.w,l.h],orientation:l.w>l.h?'landscape':'portrait',compress:true,precision:16});
  pdf.setProperties({title:'Schweizer Kartengenerator',subject:`Schweizer Karte, Massstab 1:${l.scale}`,creator:'Schweizer Kartengenerator · © swisstopo Daten'});
  return pdf;
}
function addAttribution(pdf,l){
  const txt=drawing.routes.length?`© swisstopo · © OpenStreetMap-Mitwirkende · 1:${format(l.scale)}`:`© swisstopo · 1:${format(l.scale)}`;
  pdf.setFont('helvetica','normal');pdf.setFontSize(7);
  const tw=pdf.getTextWidth(txt);const x=l.w-2-tw;
  pdf.setFillColor(255,255,255);pdf.rect(x-1.5,l.h-5.5,tw+3,4.6,'F');
  pdf.setTextColor(35,42,50);pdf.text(txt,l.w-3,l.h-2.4,{align:'right'});
}
function saveBlob(data,name,mime){
  const blob=data instanceof Blob?data:new Blob([data],{type:mime});
  const u=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),20000);
}
function fileStem(){
  const c=cfg();
  const size=c.paper==='Benutzerdefiniert'
    ?`Benutzerdefiniert_${c.customWidth}x${c.customHeight}mm`
    :`${c.paper}_${c.orientation}`;
  return `CH_${size}_1-${c.scale}_${Math.round(c.e)}-${Math.round(c.n)}`;
}
async function pdfWmsMap(l,signal){
  const style=cartographyForScale(l.scale,l.mapStyle);
  const total=printPixels(l),chunk=1024;
  const cols=Math.ceil(total.width/chunk),rows=Math.ceil(total.height/chunk);
  const blocks=cols*rows;
  if(blocks>1200)throw new Error(`${blocks} WMS-Druckblöcke wären nötig. Bitte für grosse Formate Originaldruck oder geringere DPI wählen.`);
  const pdf=freshPdf(l);
  pdf.saveGraphicsState();pdf.rect(l.margin,l.margin,l.innerW,l.innerH,null);pdf.clip();pdf.discardPath();
  let count=0;
  for(let iy=0;iy<rows;iy++)for(let ix=0;ix<cols;ix++){
      if(signal?.aborted)throw abortErr();
      const x0=ix*chunk,y0=iy*chunk;
      const w=Math.min(chunk,total.width-x0),h=Math.min(chunk,total.height-y0);
      const bbox=printedBlockBounds(l,total,x0,y0,w,h);
      const url=wmsGetMapUrl(style.wmts,bbox,w,h);
      let response=null;
      for(let attempt=0;attempt<3;attempt++){
        try{
          response=await fetch(url,{signal});
          if(response.ok && (response.headers.get('content-type')||'').startsWith('image/'))break;
          if(response.ok)throw new Error(`WMS lieferte statt einer Karte ${response.headers.get('content-type')||'unbekannten Inhalt'}.`);
          if(attempt===2)throw new Error(`WMS HTTP ${response.status} bei Block ${ix+1}/${iy+1}.`);
        }catch(e){if(signal.aborted)throw abortErr();if(attempt===2)throw e;}
        await new Promise(resolve=>setTimeout(resolve,150*(attempt+1)));
      }
      if(!response?.ok)throw new Error('Kartenabruf fehlgeschlagen.');
      const mime=response.headers.get('content-type')||'image/jpeg';
      const bmp=await createImageBitmap(new Blob([await response.arrayBuffer()],{type:mime}));
      const raw=document.createElement('canvas');raw.width=w;raw.height=h;
      raw.getContext('2d').drawImage(bmp,0,0,w,h);bmp.close?.();
      const out=colourizeBlock(raw,w,h,selectedRegion,l,total,x0,y0,mode);
      const paperX=l.margin+x0/total.width*l.innerW,paperY=l.margin+y0/total.height*l.innerH;
      const paperW=w/total.width*l.innerW,paperH=h/total.height*l.innerH;
      pdf.addImage(out.toDataURL('image/jpeg',.97),'JPEG',paperX,paperY,paperW,paperH,undefined,'NONE');
      count++;
      if(count%3===0||count===blocks){
        status(`WMS-Kartendruck ${style.label}: ${count}/${blocks} Bildblöcke …`);
        await new Promise(resolve=>setTimeout(resolve,0));
      }
  }
  pdf.restoreGraphicsState();
  overlayPdf(pdf,l);
  addAttribution(pdf,l);
  return pdf;
}
async function pdfMap(l,signal,exportSmudges=[]){
  if(mode==='karte'||mode==='grau')return pdfWmsMap(l,signal);
  const plan=tilePlan(cfg());
  if(plan.tiles.length>3200)throw new Error(`Zu viele Kacheln (${plan.tiles.length}). Papierformat/Massstab kleiner oder Ausgabeziel niedriger wählen.`);
  const pdf=freshPdf(l);
  pdf.saveGraphicsState();pdf.rect(l.margin,l.margin,l.innerW,l.innerH,null);pdf.clip();pdf.discardPath();
  const size=plan.resolution*256*1000/l.scale;
  const tileKey=t=>t.x+':'+t.y;
  const tileIndex=new Map(plan.tiles.map(t=>[tileKey(t),t]));
  const buffers=new Map();
  async function fetchTile(tile){
    const key=tileKey(tile);
    if(buffers.has(key))return buffers.get(key);
    const pending=(async()=>{
      const url=tileUrl(mode,plan.z,tile.x,tile.y,l.scale,l.mapStyle);
      let response=null;
      for(let attempt=0;attempt<3;attempt++){
        try{response=await fetch(url,{signal});if(response.ok)break;
        }catch(e){if(signal.aborted)throw abortErr();if(attempt===2)throw e;}
      }
      if(!response?.ok)throw new Error(`WMTS-Kachel ${tile.x}/${tile.y} fehlt (HTTP ${response?.status}). PDF nicht erstellt.`);
      const mime=response.headers.get('content-type')||'';
      if(!mime.includes('image/'))throw new Error('WMTS lieferte keine Bilddaten – Export abgebrochen.');
      return new Uint8Array(await response.arrayBuffer());
    })();
    buffers.set(key,pending);
    while(buffers.size>64)buffers.delete(buffers.keys().next().value);
    return pending;
  }
  async function aerialTile(base,tile){
    const span=plan.resolution*256;
    const tileLayout={b:{minE:tile.minE,maxN:tile.maxN},groundW:span,groundH:span};
    const rect={minE:tile.minE,maxE:tile.minE+span,minN:tile.maxN-span,maxN:tile.maxN};
    const land=selectedRegion.swissLandGeometry;
    if(!land||!smudgesIntersect(exportSmudges,rect))
      return renderAerialZones(base,256,256,selectedRegion,land,tileLayout,{width:256,height:256});
    // Same neighbourhood on both sides of each WMTS tile seam.
    const left=tileIndex.has((tile.x-1)+':'+tile.y)?SMUDGE_HALO:0;
    const right=tileIndex.has((tile.x+1)+':'+tile.y)?SMUDGE_HALO:0;
    const top=tileIndex.has(tile.x+':'+(tile.y-1))?SMUDGE_HALO:0;
    const bottom=tileIndex.has(tile.x+':'+(tile.y+1))?SMUDGE_HALO:0;
    const padded=document.createElement('canvas');padded.width=256+left+right;padded.height=256+top+bottom;
    const pctx=padded.getContext('2d');
    pctx.drawImage(base,left,top);
    for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
      if(!dx&&!dy)continue;
      const neighbour=tileIndex.get((tile.x+dx)+':'+(tile.y+dy));
      if(!neighbour)continue;
      const bmp=await createImageBitmap(new Blob([await fetchTile(neighbour)],{type:'image/jpeg'}));
      pctx.drawImage(bmp,left+dx*256,top+dy*256);bmp.close?.();
    }
    const result=renderAerialZones(padded,padded.width,padded.height,selectedRegion,land,tileLayout,{width:256,height:256},-left,-top,exportSmudges);
    const out=document.createElement('canvas');out.width=256;out.height=256;
    out.getContext('2d').drawImage(result,left,top,256,256,0,0,256,256);
    return out;
  }
  for(let index=0;index<plan.tiles.length;index+=6){
    if(signal.aborted)throw abortErr();
    const batch=plan.tiles.slice(index,index+6);
    const loaded=await Promise.all(batch.map(async tile=>({tile,buffer:await fetchTile(tile)})));
    for(const {tile,buffer} of loaded){
      const [x,y]=toPaper(l,tile.minE,tile.maxN);
      if(selectedRegion || mode==='grau'){
        const bitmap=await createImageBitmap(new Blob([buffer],{type:'image/jpeg'}));
        const base=document.createElement('canvas');base.width=256;base.height=256;
        const bctx=base.getContext('2d');bctx.drawImage(bitmap,0,0,256,256);bitmap.close?.();
        const composited=document.createElement('canvas');composited.width=256;composited.height=256;
        const cctx=composited.getContext('2d');cctx.filter='grayscale(1)';cctx.drawImage(base,0,0);cctx.filter='none';
        if(selectedRegion && mode!=='grau' && mode!=='luftbild'){
          cctx.fillStyle=`rgba(255,255,255,${MASK_LIGHTEN_ALPHA})`;cctx.fillRect(0,0,256,256);
          for(const geometry of highlightParts(selectedRegion)){
            cctx.save();
            applyGeometryPath(cctx,geometry,(e,n)=>[(e-tile.minE)/plan.resolution,(tile.maxN-n)/plan.resolution]);
            cctx.clip('evenodd');cctx.drawImage(base,0,0);cctx.restore();
          }
        }
        const finalTile=(selectedRegion&&mode==='luftbild')
          ? await aerialTile(base,tile)
          : composited;
        pdf.addImage(finalTile.toDataURL('image/jpeg',.97),'JPEG',x,y,size,size,undefined,'FAST');
      }else pdf.addImage(buffer,'JPEG',x,y,size,size,undefined,'FAST');
    }
    status(`Druck-PDF: ${Math.min(index+6,plan.tiles.length)}/${plan.tiles.length} WMTS-Kacheln (${plan.resolution} m/Pixel) …`);
    // Yield to browser after each batch to keep buttons responsive.
    await new Promise(ok=>setTimeout(ok,0));
  }
  pdf.restoreGraphicsState();
  overlayPdf(pdf,l);
  addAttribution(pdf,l);
  return pdf;
}
async function prepareContours(signal){
  const l=layout(cfg());const step=Number($('sampling').value),interval=Number($('interval').value);
  if(!(interval>=1&&interval<=1000))throw new Error('Äquidistanz muss zwischen 1 und 1 000 m liegen.');
  if(step<2||step>50)throw new Error('Rasterprobe muss 2 bis 50 m betragen.');
  const files=[...$('heightFiles').files];
  const grid=await getHeightGrid(l.b,step,{files,onProgress:s=>status(s),signal,retries:2});
  if(signal.aborted)throw abortErr();
  status('Berechne Höhenlinien (Marching Squares) …');
  const result=computeContours(grid,interval);
  if(!result.levels.length)throw new Error('Keine Höhenlinien bei dieser Äquidistanz im Gebiet.');
  contourResult=result;contourLayout={...l,contourInterval:interval};
  $('contourExports').hidden=false;
  schedule(false);
  status(`${result.levels.length} Höhenstufen zwischen ${format(result.min,1)} und ${format(result.max,1)} m · ${format(result.totalSegments)} Liniensegmente.`, 'success');
  return result;
}
function pdfContour(l,result){
  const pdf=freshPdf(l);pdf.saveGraphicsState();pdf.rect(l.margin,l.margin,l.innerW,l.innerH,null);pdf.clip();pdf.discardPath();
  pdf.setDrawColor(20,27,35);pdf.setLineCap('round');pdf.setLineJoin('round');
  const it=Number($('interval').value),major=Number($('majorEvery').value),stroke=Number($('stroke').value);
  for(const lev of result.levels){
    const thick=major>0&&Math.abs(lev.height/(major*it)-Math.round(lev.height/(major*it)))<1e-8;
    pdf.setLineWidth(stroke*(thick?1.45:1));
    for(const path of lev.paths){
      const first=toPaper(l,...path[0]);pdf.moveTo(...first);
      for(let i=1;i<path.length;i++)pdf.lineTo(...toPaper(l,...path[i]));
      pdf.stroke();
    }
  }
  pdf.restoreGraphicsState();
  overlayPdf(pdf,l);
  addAttribution(pdf,l);return pdf;
}
async function runTask(fn){
  if(working)return;working=true;aborter=new AbortController();
  $('cancel').hidden=false;
  for(const id of ['pdfButton','makeContours','svgAll','zipLevels'])$(id).disabled=true;
  try{await fn(aborter.signal);}catch(e){status(errorText(e),'error');console.error(e);}
  finally{working=false;aborter=null;$('cancel').hidden=true;for(const id of ['pdfButton','makeContours','svgAll','zipLevels'])$(id).disabled=false;}
}
async function requireSwissLandForExport(){
  if(mode!=='luftbild'||!selectedRegion)return;
  await requestSwissLandFor(selectedRegion);
  if(!selectedRegion.swissLandGeometry)throw new Error('PDF nicht erstellt: Die amtliche Schweizer Landesgrenze fehlt. Bitte im Gebietemenü erneut laden.');
}
async function downloadPdf(){
  await runTask(async signal=>{
    const l=layout(cfg());
    const exportGrid=currentGameGrid(l);
    const exportSmudges=mode==='luftbild'&&selectedRegion?structuredClone(smudgeStrokes):[];
    if(exportGrid?.empty&&!(mode==='kontur'&&$('contourBooklet').checked))throw new Error('Es passt keine vollständige Kachel in den Ausschnitt. Bitte Rasterweite verkleinern oder Ausschnitt vergrössern.');
    if(mode==='kontur'){
      if($('contourBooklet').checked){
        // Den Dateidialog VOR dem asynchronen Geländedownload öffnen,
        // da Chromium nach einem await die Nutzeraktivierung verlieren kann.
        const output=await openLargePdfOutput('Graukarton_Hoehenstufen_Buechlein_'+fileStem()+'.pdf',{
          onProgress:s=>status(s)
        });
        let booklet=null;
        try{
          const result=contourResult||await prepareContours(signal);
          if(signal.aborted)throw abortErr();
          booklet=new ContourBookletPdf(output.sink,l,result,{
            strokeMm:Number($('stroke').value),
            title:'Graukarton Hoehenstufen 1:'+l.scale,
            onProgress:s=>status(s)
          });
          const info=await booklet.create(signal);
          if(output.reveal)await output.reveal();
          status(`Höhenlinien-Büchlein erstellt: ${info.pages} Seiten, Blatt 1 Übersicht und danach je eine Höhenstufe mit Relief-Rand und Höhenzahl, ${l.w} × ${l.h} mm, Massstab 1:${format(l.scale)}. Druck bei 100 %.`, 'success');
        }catch(e){
          if(booklet)await booklet.abort().catch(()=>{});
          else await output.sink.abort().catch(()=>{});
          throw e;
        }
        return;
      }
      const result=contourResult||await prepareContours(signal);
      if(signal.aborted)throw abortErr();status('Erzeuge Vektor-PDF …');
      const pdf=pdfContour(l,result);pdf.save('Hoehenlinien_'+fileStem()+'.pdf');
    }else{
      if(mode==='luftbild'&&$('exportSource').value==='original'){
        // IMPORTANT: open the system Save dialog now, while the click still
        // carries user activation. Delayed picker calls fail in Chrome.
        const output=await openLargePdfOutput(($('allowMissingOrtho').checked?'SWISSIMAGE_mit_Datenluecken_':'SWISSIMAGE_')+fileStem()+'.pdf',{onProgress:s=>status(s)});
        const streamed=new IncrementalA0Pdf(output.sink,{
          pageWidthMm:l.w,pageHeightMm:l.h,title:'SWISSIMAGE Luftbild '+fileStem(),scale:l.scale
        });
        try{
          await streamed.start();
          await requireSwissLandForExport();
          const {nativeDpi,gapBlocks,fallbackBlocks}=await createOriginalRasterPdf(l,mode,selectedRegion,[...$('mapFiles').files],{
            signal,onProgress:s=>status(s),streamPdf:streamed,
            allowMissingOrtho:$('allowMissingOrtho').checked,
            smudges:exportSmudges,
            drawStreamOverlay:overlayStream
          });
          if(signal.aborted)throw abortErr();
          const info=await streamed.finish();
          if(output.reveal)await output.reveal();
          status(`SWISSIMAGE-Druck-PDF fertig: ${l.w} × ${l.h} mm · ${l.dpi} dpi · ${format(info.images)} Bildblöcke · ${format(info.bytes/1e6,1)} MB · Quelle effektiv ca. ${Math.round(nativeDpi)} dpi.${fallbackBlocks?` ${format(fallbackBlocks)} Bildblöcke ausserhalb/ohne Originaldaten wurden mit dem swisstopo-Bilddienst ergänzt.`:''}${gapBlocks?` ACHTUNG: ${format(gapBlocks)} Bildblöcke bleiben als weisse Restlücken sichtbar.`:''} Drucken mit 100 %.`,gapBlocks?'warning':'success');
        }catch(e){await streamed.abort().catch(()=>{});throw e;}
        return;
      }
      if($('exportSource').value==='original'){
        await requireSwissLandForExport();
        const {pdf,nativeDpi,gapBlocks,fallbackBlocks}=await createOriginalRasterPdf(l,mode,selectedRegion,[...$('mapFiles').files],{
          signal,onProgress:s=>status(s),freshPdf,addAttribution,
          drawPdfOverlay:overlayPdf,
          drawStreamOverlay:overlayStream,
          allowMissingOrtho:$('allowMissingOrtho').checked,
          smudges:exportSmudges
        });
        if(signal.aborted)throw abortErr();
        pdf.save('Original_'+l.dpi+'dpi_'+fileStem()+'.pdf');
        status(`Druck-PDF mit ${l.dpi} dpi erstellt (Quelle effektiv ca. ${Math.round(nativeDpi)} dpi).${fallbackBlocks?` ${format(fallbackBlocks)} Bildblöcke wurden mit dem swisstopo-Bilddienst ergänzt.`:''}${gapBlocks?` ${format(gapBlocks)} Blöcke bleiben als weisse Restlücken markiert.`:''} Massstab beim Druck 100 %.`, gapBlocks?'warning':'success');
        return;
      }
      await requireSwissLandForExport();
      const pdf=await pdfMap(l,signal,exportSmudges);if(signal.aborted)throw abortErr();
      pdf.save('WMTS_'+fileStem()+'.pdf');
    }
    status('PDF erstellt. Beim Ausdrucken 100 % / tatsächliche Grösse wählen.', 'success');
  });
}
function ensureContours(){
  if(!contourResult||!contourLayout)throw new Error('Zuerst Höhenlinien berechnen.');
  if(contourLayout.b.minE!==layout(cfg()).b.minE||contourLayout.b.maxN!==layout(cfg()).b.maxN)throw new Error('Ausschnitt verändert. Höhenlinien erneut berechnen.');
  return {result:contourResult,l:contourLayout};
}
function downloadSvg(){
  try{
    const {result,l}=ensureContours();const stroke=Number($('stroke').value),majorEvery=Number($('majorEvery').value);
    const grid=currentGameGrid(l);
    if(grid?.empty)throw new Error('Kein vollständiges Spielfeld im Ausschnitt. Rasterweite oder Kartenausschnitt ändern.');
    const baseSvg=svgForContours(result,l,{stroke,majorEvery});
    const withDrawings=baseSvg.replace('</svg>',drawingGridSvg(l,drawing,grid)+'\n</svg>');
    saveBlob(withDrawings,'Hoehenlinien_'+fileStem()+'.svg','image/svg+xml;charset=utf-8');
    status('SVG-Gesamtkarte erstellt (echte Vektorkonturen).','success');
  }catch(e){status(errorText(e),'error');}
}
async function downloadStageZip(){
  await runTask(async signal=>{
    const Zip=globalThis.JSZip;if(!Zip)throw new Error('JSZip nicht geladen. CDN/Internet prüfen.');
    const {result,l}=ensureContours(),zip=new Zip(),stroke=Number($('stroke').value),majorEvery=Number($('majorEvery').value);
    zip.file('Hoehenlinien_GESAMT.svg',svgForContours(result,l,{stroke,majorEvery}));
    zip.file('README.txt',`Schnittvorlagen aus swissALTI3D (© swisstopo)\nMassstab 1:${l.scale}, Blatt ${l.w} x ${l.h} mm\nÄquidistanz ${l.contourInterval} m; Höhen LN02\nJede Datei enthält die Linien einer Höhenstufe als echte Vektoren.\nAlle Dateien beim Druck 100 Prozent / tatsächliche Grösse.\nRandberührende Kurven sind offene Höhenlinien (KEINE geschlossenen Schneideflächen).\n`);
    for(let i=0;i<result.levels.length;i++){
      if(signal.aborted)throw abortErr();
      const level=result.levels[i].height,name=`Stufe_${String(level).replace('.','_').padStart(5,'0')}m.svg`;
      zip.file(name,svgForContours(result,l,{level,stroke,majorEvery:0}));
      if(i%10===0)status(`Packe Höhenstufe ${i+1}/${result.levels.length} …`);
    }
    const blob=await zip.generateAsync({type:'blob',compression:'DEFLATE',compressionOptions:{level:6}},meta=>status(`Erzeuge ZIP: ${Math.round(meta.percent)} % …`));
    if(signal.aborted)throw abortErr();saveBlob(blob,'Graukarton_Stufen_'+fileStem()+'.zip','application/zip');
    status(`${result.levels.length} separate Höhenstufen als SVG-ZIP erstellt.`,'success');
  });
}

// Political boundaries: searchable municipality, fixed selection of all 26 cantons.
for(const [code,name] of CANTONS){
  const opt=document.createElement('option');opt.value=name;opt.textContent=`${code} – ${name}`;
  $('cantonSelect').appendChild(opt);
}
$('cantonSelect').value='Zug';
function cancelRegionRequests(){
  // Incrementing the generation makes already-resolved stale API responses inert.
  regionGeneration++;
  regionController?.abort();regionController=null;
  lakeController?.abort();lakeController=null;
}
function cancelSearchRequest(){searchController?.abort();searchController=null;}
function clearRegion({resetType=false}={}){
  cancelRegionRequests();cancelSearchRequest();
  selectedRegion=null;smudgeActive=false;smudgePointer=null;$('clearRegion').hidden=true;
  $('regionStatus').textContent='Keine Farbmaske gewählt. Innerhalb der gewählten Gemeinde bzw. des Kantons bleibt die Karte farbig; ausserhalb wird sie heller grau. Bei Gemeinden werden angrenzende Seen farbig mit hervorgehoben.';
  $('regionResults').hidden=true;
  if(resetType){$('regionType').value='none';$('municipalityArea').hidden=true;$('cantonArea').hidden=true;}
  schedule();
}
$('regionType').addEventListener('change',()=>{
  if(working)return;
  const kind=$('regionType').value;
  clearRegion();$('municipalityArea').hidden=kind!=='gemeinde';$('cantonArea').hidden=kind!=='kanton';
});
$('clearRegion').addEventListener('click',()=>clearRegion({resetType:true}));
$('retryCountryBorder').addEventListener('click',()=>{if(!selectedRegion)return;resetSwissLandGeometry();void requestSwissLandFor(selectedRegion);});
function lakeSummary(region){
  const list=region.lakeGeometries||[],names=region.lakeNames||[];
  if(!list.length)return '';
  return ` · ${list.length} See${list.length===1?'':'n'} vollständig farbig${names.length?' ('+names.slice(0,3).join(', ')+(names.length>3?' …':'')+')':''}`;
}
function isActiveRegion(selection,gen){
  return gen===regionGeneration&&selectedRegion===selection;
}
async function loadLakesInBackground(selection,gen,signal){
  try{
    const extra=await getAdjacentLakeGeometry(selection.geometry,signal,{
      concurrency:3,
      onProgress:({completed,total})=>{
        if(!isActiveRegion(selection,gen)||signal.aborted)return;
        // A brief, independent progress line; the map itself is already usable.
        $('regionStatus').textContent=`Gemeinde ${selection.name}: Grenze geladen (${format(selection.geometry.points)} Punkte). Seen werden im Hintergrund geprüft: ${completed}/${total} Teilabfragen. Karte bereits verwendbar.`;
      }
    });
    if(!isActiveRegion(selection,gen)||signal.aborted)return;
    selection.lakeGeometries=extra.geometries||[];
    selection.lakeNames=extra.lakes||[];
    selection.previewLakeGeometries=selection.lakeGeometries.map(g=>simplifyGeometryForPreview(g,3));
    selection.lakesPending=false;
    const warnings=extra.warnings||[];
    const summary=lakeSummary(selection);
    const lack=!selection.lakeGeometries.length&&!warnings.length?' · Keine angrenzenden Seen gefunden':'';
    const warn=warnings.length?` · Seenprüfung teilweise fehlgeschlagen (${warnings.length} Hinweis${warnings.length===1?'':'e'}): ${warnings.slice(0,2).join(' / ')}`:'';
    $('regionStatus').textContent=`Gemeinde ${selection.name}: Grenze geladen (${format(selection.geometry.points)} Punkte)${summary}${lack}${warn}.`;
    schedule(false);
    if(warnings.length)status(`Gemeinde ${selection.name} geladen; die Seenabfrage war teilweise unvollständig. ${warnings[0]}`,'');
  }catch(e){
    if(!isActiveRegion(selection,gen)||signal.aborted)return;
    selection.lakesPending=false;
    $('regionStatus').textContent=`Gemeinde ${selection.name}: Grenze vollständig geladen; angrenzende Seen konnten nicht zuverlässig geprüft werden (${errorText(e)}).`;
    status('Die Gemeinde ist bereits verwendbar. Zusätzliche Seeflächen konnten nicht geladen werden.','');
  }finally{
    if(isActiveRegion(selection,gen)&&lakeController?.signal===signal)lakeController=null;
  }
}
async function assignRegion(record,kind){
  if(working)return;
  cancelRegionRequests();
  const gen=regionGeneration,controller=new AbortController();regionController=controller;
  $('regionStatus').textContent=`Lade amtliche Grenze von ${record.name} …`;
  try{
    const geometry=await getRegionGeometry(record.id,kind,controller.signal);
    if(gen!==regionGeneration||controller.signal.aborted||$('regionType').value!==kind)return;
    // Apply immediately. No second API call is required before displaying Scuol.
    const selection={name:record.name,kind,geometry,
      previewGeometry:simplifyGeometryForPreview(geometry,3),
      lakeGeometries:[],previewLakeGeometries:[],lakeNames:[],lakesPending:kind==='gemeinde'};
    selectedRegion=selection;
    updateCountryZoneStatus();
    void requestSwissLandFor(selection);
    $('clearRegion').hidden=false;$('regionResults').hidden=true;
    if($('fitRegion').checked){
      const l=layout(cfg()),f=fitRegion(geometry,l.innerW,l.innerH);
      $('east').value=Math.round(f.e);$('north').value=Math.round(f.n);$('scale').value=f.scale;
      invalidateContours();
    }
    const ready=`${kind==='kanton'?'Kanton':'Gemeinde'} ${record.name}: Grenze geladen (${format(geometry.points)} amtliche Grenzpunkte).`;
    $('regionStatus').textContent=kind==='gemeinde'?ready+' Seen werden separat im Hintergrund geprüft.':ready;
    regionController=null;
    schedule(false);status(`${record.name}: Gemeindegrenze sofort aktiv.`, 'success');
    if(kind==='gemeinde'){
      const lakes=new AbortController();lakeController=lakes;
      // Never await lake lookup here: even large communes remain interactive.
      void loadLakesInBackground(selection,gen,lakes.signal);
    }
  }catch(e){
    if(gen!==regionGeneration||controller.signal.aborted)return;
    regionController=null;
    // A failed new request does not erase a previously valid selection.
    status('Grenzdaten fehlgeschlagen: '+errorText(e),'error');
    $('regionStatus').textContent=`Grenzabruf für ${record.name} fehlgeschlagen. ${selectedRegion?'Vorheriges Gebiet bleibt gewählt.':'Keine Maske aktiviert.'}`;
    schedule();
  }
}
async function findMunicipality(){
  const q=$('municipalitySearch').value.trim();if(!q)return;
  cancelSearchRequest();const controller=new AbortController();searchController=controller;
  $('regionStatus').textContent=`Suche politische Gemeinde «${q}» …`;$('regionResults').hidden=true;
  try{
    const matches=await searchRegions(q,'gemeinde',controller.signal);
    if(searchController!==controller||controller.signal.aborted||$('regionType').value!=='gemeinde')return;
    if(!matches.length){$('regionStatus').textContent=`Keine politische Gemeinde zu «${q}» gefunden (beide swisstopo-Suchwege geprüft).`;return;}
    const target=$('regionResults');target.replaceChildren();
    for(const record of matches){
      const b=document.createElement('button');b.textContent=record.name;
      b.addEventListener('click',()=>assignRegion(record,'gemeinde'));target.appendChild(b);
    }
    target.hidden=false;$('regionStatus').textContent=`${matches.length} Treffer – eine Gemeinde auswählen.`;
  }catch(e){
    if(controller.signal.aborted||searchController!==controller)return;
    $('regionStatus').textContent='Gemeindesuche fehlgeschlagen: '+errorText(e);
    status('Gemeindesuche fehlgeschlagen: '+errorText(e),'error');
  }finally{if(searchController===controller)searchController=null;}
}
$('findMunicipality').addEventListener('click',findMunicipality);
$('municipalitySearch').addEventListener('keydown',e=>{if(e.key==='Enter')findMunicipality();});
$('selectCanton').addEventListener('click',async()=>{
  const name=$('cantonSelect').value;
  $('regionStatus').textContent=`Suche Kanton ${name} …`;
  try{
    const matches=await searchRegions(name,'kanton');
    if($('regionType').value!=='kanton')return;
    if(!matches.length)throw new Error('Kanton nicht gefunden.');
    const normalized=x=>x.replace(/<[^>]*>/g,'').toLowerCase().replace(/^kanton\s+/,'').trim();
    const record=matches.find(x=>normalized(x.name)===normalized(name))||matches[0];
    await assignRegion(record,'kanton');
  }catch(e){status('Kantonswahl fehlgeschlagen: '+errorText(e),'error');}
});
$('exportSource').addEventListener('change',()=>{syncAllowMissingOrtho();schedule();});
$('allowMissingOrtho').addEventListener('change',()=>{$('allowMissingOrtho').dataset.touched='1';schedule();});
$('gameGridEnabled').addEventListener('change',()=>{
  if(!$('gameGridEnabled').checked)$('gameGridFullCells').checked=false;
  $('gameGridFullCells').disabled=!$('gameGridEnabled').checked;
  schedule();
});
$('gameGridFullCells').addEventListener('change',()=>{
  if($('gameGridFullCells').checked)$('gameGridEnabled').checked=true;
  $('gameGridFullCells').disabled=!$('gameGridEnabled').checked;
  schedule();
});
$('mapFiles').addEventListener('change',()=>{
  status(`${$('mapFiles').files.length} lokale Karten-GeoTIFFs ausgewählt.`);
  if($('mapFiles').files.length&&$('exportSource').value==='wmts')$('exportSource').value='original';
  schedule();
});

for(const button of document.querySelectorAll('[data-drawtool]'))button.addEventListener('click',()=>activateDrawTool(button.dataset.drawtool));
for(const button of document.querySelectorAll('#drawingColors button'))button.addEventListener('click',()=>{
  if(drawColor!==button.dataset.color){drawColor=button.dataset.color;if(drawTool==='route')endRouteEditing();}
  document.querySelectorAll('#drawingColors button').forEach(b=>b.classList.toggle('chosen',b===button));
  drawingDescription(`Linienfarbe: ${button.title}. ${drawTool==='route'?'Neue Route beginnt mit dem nächsten Klick.':''}`);
  schedule(false);
});
$('transportMode').addEventListener('change',()=>{endRouteEditing();drawingDescription(`Verkehrsmittel: ${TRANSPORT[$('transportMode').value]}. Startpunkt anklicken.`);schedule(false);});
$('drawingUndo').addEventListener('click',()=>{
  if(routeBusy)return;
  if(pendingStart&&!activeRouteId){endRouteEditing();drawingDescription('Unfertiger Startpunkt aufgehoben.');schedule(false);refreshDrawingItems();return;}
  if(!drawingHistory.length)return;
  drawing=safeDrawing(JSON.parse(drawingHistory.pop()));endRouteEditing();commitDrawing();drawingDescription('Letzte Änderung rückgängig gemacht.');
});
$('drawingClear').addEventListener('click',()=>{
  if(routeBusy||!drawingCount(drawing))return;
  if(!confirm(`Alle ${drawing.routes.length} Route(n) und ${drawing.circles.length} Spielfigur(en) löschen?`))return;
  rememberDrawing();endRouteEditing();drawing={routes:[],circles:[]};commitDrawing();drawingDescription('Spielfeld vollständig gelöscht.');
});
$('drawingExport').addEventListener('click',()=>{
  const data={format:'Schweizer Kartengenerator Spielfeld',version:2,coordinateSystem:'EPSG:2056',...drawing,smudges:smudgeStrokes};
  saveBlob(JSON.stringify(data,null,2),'Spielfeld_CH_LV95.json','application/json');
  drawingDescription('Spielfeld als JSON gespeichert – Wege und Spielfiguren sind wieder ladbar.');
});
$('drawingImport').addEventListener('change',async()=>{
  const file=$('drawingImport').files?.[0];if(!file)return;
  try{
    if(file.size>10000000)throw new Error('JSON-Datei ist zu gross.');
    const json=JSON.parse(await file.text());
    if(json.coordinateSystem!=='EPSG:2056')throw new Error('Die Datei ist nicht im Schweizer LV95-Koordinatensystem.');
    const next=safeDrawing(json);rememberDrawing();endRouteEditing();drawing=next;
    if(Array.isArray(json.smudges)){rememberSmudges();smudgeStrokes=validateSmudges(json.smudges);persistSmudges();}
    commitDrawing();drawingDescription(`${next.routes.length} Routen, ${next.circles.length} Spielfiguren und ${smudgeStrokes.length} Verwisch-Striche geladen.`);
  }catch(err){status('Spielfeld konnte nicht geladen werden: '+errorText(err),'error');}
  finally{$('drawingImport').value='';}
});
document.addEventListener('keydown',event=>{
  if(event.key!=='Escape')return;
  if(smudgeActive){event.preventDefault();finishSmudge();setSmudgeActive(false);return;}
  if(drawTool!=='move'){event.preventDefault();activateDrawTool('move');drawingDescription('Zeichnen mit Esc beendet. Bereits gezeichnete Etappen bleiben erhalten.');}
});
refreshDrawingItems();
// Accordion: only one menu open. Closing a panel keeps its current committed values.
for(const panel of document.querySelectorAll('.settings-panel')){
  panel.addEventListener('toggle',()=>{
    if(!panel.open)return;
    for(const other of document.querySelectorAll('.settings-panel'))if(other!==panel&&other.open)other.open=false;
    if(panel.id==='spielSection')setGeographyLock(true);
  });
}
$('lockMap').addEventListener('click',()=>setGeographyLock(!geographyLocked));
for(const id of inputs){
  $(id).addEventListener('change',()=>{
    if(id==='paper')syncPaperFields();
    if(!['stroke','majorEvery','mapStyle'].includes(id))invalidateContours();schedule();
  });
  $(id).addEventListener('input',()=>{
    if(id==='paper')syncPaperFields();
    if(!['stroke','majorEvery','mapStyle'].includes(id))invalidateContours();schedule();
  });
}
for(const btn of document.querySelectorAll('.mode'))btn.addEventListener('click',()=>setMode(btn.dataset.mode));
for(const btn of document.querySelectorAll('#scales button'))btn.addEventListener('click',()=>{$('scale').value=btn.dataset.scale;invalidateContours();schedule();});
$('findPlace').addEventListener('click',searchPlace);
$('searchText').addEventListener('keydown',e=>{if(e.key==='Enter')searchPlace();});
$('resetGeography').addEventListener('click',()=>{
  if(geographyLocked){status('Karte zuerst entsperren, um das Kartenzentrum zu ändern.');return;}
  $('east').value=2693000;$('north').value=1231000;invalidateContours();resetVisualView();schedule();
});
$('resetCenter').addEventListener('click',resetVisualView);
$('zoomIn').addEventListener('click',()=>visualZoom(1.35));
$('zoomOut').addEventListener('click',()=>visualZoom(1/1.35));
$('makeContours').addEventListener('click',()=>runTask(prepareContours));
$('pdfButton').addEventListener('click',downloadPdf);
$('contourBooklet').addEventListener('change',updateContourPdfLabel);
$('svgAll').addEventListener('click',downloadSvg);
$('zipLevels').addEventListener('click',downloadStageZip);
$('cancel').addEventListener('click',()=>aborter?.abort());
$('heightFiles').addEventListener('change',()=>{invalidateContours();status(`${$('heightFiles').files.length} lokale GeoTIFF-Datei(en) ausgewählt.`);schedule();});
$('smudgeTool').addEventListener('click',()=>setSmudgeActive(!smudgeActive));
$('smudgeUndo').addEventListener('click',()=>{finishSmudge();if(smudgeHistory.length)smudgeStrokes=JSON.parse(smudgeHistory.pop());else smudgeStrokes.pop();persistSmudges();syncSmudgeUI();queueSmudgeOverlay();});
$('smudgeClear').addEventListener('click',()=>{
  finishSmudge();if(!smudgeStrokes.length)return;
  if(!confirm('Alle lokalen Verwisch-Striche entfernen?'))return;
  rememberSmudges();smudgeStrokes=[];persistSmudges();syncSmudgeUI();queueSmudgeOverlay();
});
$('smudgeDiameter').addEventListener('change',syncSmudgeUI);
$('smudgeStrength').addEventListener('change',syncSmudgeUI);
$('smudgeSoftness').addEventListener('change',syncSmudgeUI);
$('smudgeErase').addEventListener('change',syncSmudgeUI);
let drag=null,suppressDrawingClick=false;
canvas.addEventListener('pointerdown',e=>{
  if(smudgeActive&&startSmudge(e))return;
  if(working||(drawTool!=='move'&&!e.shiftKey&&e.button!==1))return;
  drag={x:e.clientX,y:e.clientY,e:cfg().e,n:cfg().n,vx:view.x,vy:view.y,moved:false};
  suppressDrawingClick=false;
  if(e.button===1)e.preventDefault();
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('click',e=>{
  if(suppressDrawingClick){suppressDrawingClick=false;return;}
  drawingClick(e);
});
canvas.addEventListener('pointermove',e=>{
  if(smudgeActive&&smudgePointer){continueSmudge(e);return;}
  if(!drag)return;
  const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
  if(Math.abs(dx)+Math.abs(dy)>3){drag.moved=true;suppressDrawingClick=true;}
  if(geographyLocked||e.shiftKey||e.buttons===4){
    view.x=drag.vx+dx;view.y=drag.vy+dy;applyView();return;
  }
  const l=layout(cfg());const metersPerPx=l.w*l.scale/(1000*Math.max(1,canvas.clientWidth));
  $('east').value=Math.round(drag.e-dx*metersPerPx/view.zoom);
  $('north').value=Math.round(drag.n+dy*metersPerPx/view.zoom);
  invalidateContours();schedule(false);
});
for(const event of ['pointerup','pointercancel'])canvas.addEventListener(event,()=>{finishSmudge();drag=null;});
canvas.addEventListener('wheel',e=>{
  e.preventDefault();
  visualZoom(e.deltaY>0?1/1.18:1.18,e.clientX,e.clientY);
},{passive:false});
window.addEventListener('resize',()=>schedule());
syncPaperFields();
$('gameGridFullCells').disabled=!$('gameGridEnabled').checked;
schedule(false);
