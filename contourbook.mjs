/** Graukarton-Höhenlinienbuch: Blatt 1 = alle Konturen, danach je eine Höhe.
 * Auf jeder Seite: exakter Reliefrahmen. Einzelseiten: nur Höhenzahl.
 * Keine Titel, Schraffuren, Seitenzahlen oder andere Druckbeschriftungen.
 * Vektorausgabe direkt in einen PDF-Dateistream.
 */
import {toPaper} from './core.mjs';

const encoder=new TextEncoder();
const P=72/25.4;
const bytes=x=>typeof x==='string'?encoder.encode(x):x instanceof Uint8Array?x:new Uint8Array(x);
const n=x=>{
  if(!Number.isFinite(x))throw new Error('Ungültige PDF-Koordinate.');
  return Number(x.toFixed(5)).toString();
};
const pdfText=s=>String(s).normalize('NFKD').replace(/[^\x20-\x7e]/g,'?').replace(/\\/g,'\\\\').replace(/\(/g,'\\(').replace(/\)/g,'\\)');

export function orderedContourLevels(result){
  if(!Array.isArray(result?.levels)||!result.levels.length)throw new Error('Keine Höhenstufen vorhanden.');
  const levels=[...result.levels].sort((a,b)=>a.height-b.height);
  for(const level of levels){
    if(!Number.isFinite(level.height)||!Array.isArray(level.paths))throw new Error('Ungültige Höhenstufe.');
    for(const path of level.paths){
      if(!Array.isArray(path)||path.length<2)throw new Error(`Ungültige Kontur bei ${level.height} m.`);
      for(const pt of path){
        if(!Array.isArray(pt)||pt.length<2||!Number.isFinite(pt[0])||!Number.isFinite(pt[1]))
          throw new Error(`Ungültiger Punkt bei ${level.height} m.`);
      }
    }
  }
  return levels;
}
function pt(mm){return n(mm*P);}
function paperY(l,topMm){return pt(l.h-topMm);}
function frame(l){
  const lowY=l.h-l.margin-l.innerH;
  return ['q',`0 0 0 RG ${pt(.18)} w`,`${pt(l.margin)} ${pt(lowY)} ${pt(l.innerW)} ${pt(l.innerH)} re S`,'Q'];
}
function lines(paths,l,strokeMm){
  if(!(strokeMm>0&&strokeMm<=5))throw new Error('Ungültige Linienstärke.');
  const lowY=l.h-l.margin-l.innerH;
  const ops=['q',`${pt(l.margin)} ${pt(lowY)} ${pt(l.innerW)} ${pt(l.innerH)} re W n`,`0 0 0 RG ${pt(strokeMm)} w 1 J 1 j`];
  for(const path of paths){
    path.forEach((xy,i)=>{
      const [x,y]=toPaper(l,xy[0],xy[1]);
      ops.push(`${pt(x)} ${paperY(l,y)} ${i?'l':'m'}`);
    });
    ops.push('S');
  }
  ops.push('Q');
  return ops;
}
export function bookletOverviewPageContent(levels,l,{strokeMm=.16}={}){
  return [...frame(l),...lines(levels.flatMap(x=>x.paths),l,strokeMm)].join('\n')+'\n';
}
export function bookletLevelPageContent(level,l,{strokeMm=.16}={}){
  const ops=[...frame(l),...lines(level.paths,l,strokeMm)];
  // Height number entirely outside the relief frame and only if margin allows.
  if(l.margin>=4){
    const x=l.margin+1.2,y=l.h-2.2;
    ops.push(`BT /F1 9 Tf 0 g 1 0 0 1 ${pt(x)} ${paperY(l,y)} Tm (${pdfText(level.height)}) Tj ET`);
  }
  return ops.join('\n')+'\n';
}

export class ContourBookletPdf {
  constructor(sink,l,result,{strokeMm=.16,title='Hoehenlinienbuch',onProgress=()=>{}}={}){
    if(!sink?.write||!sink?.close||!sink?.abort)throw new Error('PDF-Dateiausgabe nicht verfügbar.');
    if(!(l.w>0&&l.h>0&&l.innerW>0&&l.innerH>0))throw new Error('Ungültiges Papierformat.');
    this.sink=sink;this.l=l;this.levels=orderedContourLevels(result);
    this.strokeMm=strokeMm;this.title=title;this.onProgress=onProgress;
    this.offset=0;this.xref=new Map();this.closed=false;this.done=false;
    this.pages=this.levels.length+1;
  }
  async write(x){const b=bytes(x);await this.sink.write(b);this.offset+=b.length;}
  async objectStart(id){this.xref.set(id,this.offset);await this.write(`${id} 0 obj\n`);}
  async objectEnd(){await this.write('endobj\n');}
  async create(signal){
    if(this.done||this.closed)throw new Error('Datei bereits abgeschlossen.');
    try{
      await this.write('%PDF-1.4\n%ContourBook\n');
      for(let i=0;i<this.pages;i++){
        if(signal?.aborted)throw new DOMException('Abgebrochen.','AbortError');
        const pageId=5+i*2,contentId=pageId+1;
        await this.objectStart(pageId);
        await this.write(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pt(this.l.w)} ${pt(this.l.h)}] /Resources << /Font << /F1 4 0 R >> >> /Contents ${contentId} 0 R >>\n`);
        await this.objectEnd();
        const data=bytes(i===0
          ?bookletOverviewPageContent(this.levels,this.l,{strokeMm:this.strokeMm})
          :bookletLevelPageContent(this.levels[i-1],this.l,{strokeMm:this.strokeMm}));
        await this.objectStart(contentId);
        await this.write(`<< /Length ${data.length} >>\nstream\n`);
        await this.write(data);await this.write('endstream\n');await this.objectEnd();
        if(i===0||i%2===0||i===this.pages-1){
          const label=i===0?'Übersicht':String(this.levels[i-1].height);
          this.onProgress(`Höhenlinien-Büchlein: Seite ${i+1} von ${this.pages} (${label}) …`);
          await new Promise(resolve=>setTimeout(resolve,0));
        }
      }
      await this.objectStart(1);await this.write('<< /Type /Catalog /Pages 2 0 R >>\n');await this.objectEnd();
      await this.objectStart(2);
      const kids=Array.from({length:this.pages},(_,i)=>`${5+2*i} 0 R`).join(' ');
      await this.write(`<< /Type /Pages /Kids [${kids}] /Count ${this.pages} >>\n`);await this.objectEnd();
      await this.objectStart(3);
      await this.write('<< /Producer (Schweizer Kartengenerator - ContourBook) >>\n');await this.objectEnd();
      await this.objectStart(4);
      await this.write('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\n');await this.objectEnd();
      const maxId=4+2*this.pages,xrefAt=this.offset;
      await this.write(`xref\n0 ${maxId+1}\n0000000000 65535 f \n`);
      for(let id=1;id<=maxId;id++){
        const o=this.xref.get(id);
        if(o==null||o>=10000000000)throw new Error(`Ungültiger PDF-Objektverweis ${id}.`);
        await this.write(`${String(o).padStart(10,'0')} 00000 n \n`);
      }
      await this.write(`trailer\n<< /Size ${maxId+1} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`);
      await this.sink.close();this.closed=true;this.done=true;
      return {pages:this.pages,bytes:this.offset};
    }catch(e){await this.abort().catch(()=>{});throw e;}
  }
  async abort(){if(this.closed)return;this.closed=true;await this.sink.abort();}
}
