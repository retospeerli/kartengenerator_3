import test from 'node:test';
import assert from 'node:assert/strict';
import {layout} from '../core.mjs';
import {orderedContourLevels,bookletOverviewPageContent,bookletLevelPageContent,ContourBookletPdf} from '../contourbook.mjs';
const c={source:'grau',paper:'A4',orientation:'quer',e:2693000,n:1231000,scale:25000,margin:5,dpi:508};
const l=layout(c);
const line=(delta=0)=>[[l.b.minE+100+delta,l.b.minN+100],[l.b.minE+300+delta,l.b.minN+300]];
const result={levels:[
  {height:620,paths:[line(1000)]},
  {height:600,paths:[line(0),line(800)]},
  {height:610,paths:[line(1400)]}
]};
function memorySink(){const chunks=[];return {closed:false,aborted:false,async write(x){chunks.push(Buffer.from(x));},async close(){this.closed=true;},async abort(){this.aborted=true;},get buffer(){return Buffer.concat(chunks);}};}
test('Höhenstufen aufsteigend, erste Übersicht enthält alle Konturen',()=>{
  const levels=orderedContourLevels(result);
  assert.deepEqual(levels.map(x=>x.height),[600,610,620]);
  const overview=bookletOverviewPageContent(levels,l);
  assert.equal((overview.match(/ m\n/g)||[]).length,4);
  assert.equal((overview.match(/\nS\n/g)||[]).length,4);
  assert.match(overview,/ re S/); // Rahmen
  assert.doesNotMatch(overview,/\bBT\b/); // keinerlei Texte
});
test('Einzelseite: genau eine Höhenstufe, Rahmen und nur Höhenzahl',()=>{
  const page=bookletLevelPageContent(orderedContourLevels(result)[0],l);
  assert.equal((page.match(/ m\n/g)||[]).length,2);
  assert.equal((page.match(/\nS\n/g)||[]).length,2);
  assert.match(page,/ re S/);
  assert.match(page,/\(600\) Tj/);
  assert.doesNotMatch(page,/Schraffur|\/3|Hoehenstufen|Hoehenlinien/);
});
test('Erhaltene v3.1 Regel: Bei Rand 0 keine Höhenzahl im Relief',()=>{
  const p=bookletLevelPageContent(result.levels[0],layout({...c,margin:0}));
  assert.doesNotMatch(p,/\bBT\b/);
});
test('Erstes Blatt + eine Seite je Höhe, gültige PDF-Verweise',async()=>{
  const sink=memorySink(); const book=new ContourBookletPdf(sink,l,result);
  const info=await book.create();const pdf=sink.buffer.toString('latin1');
  assert.equal(info.pages,4);assert.ok(sink.closed&&!sink.aborted);
  assert.match(pdf,/\/Count 4/);assert.equal((pdf.match(/\/Type \/Page\b/g)||[]).length,4);
  assert.ok(pdf.indexOf('(600) Tj')<pdf.indexOf('(610) Tj'));
  assert.ok(pdf.indexOf('(610) Tj')<pdf.indexOf('(620) Tj'));
  assert.match(pdf,/startxref\n\d+\n%%EOF\n$/);
});
test('PDF-Abbruch verwirft unvollständige Datei',async()=>{
  const sink=memorySink();const book=new ContourBookletPdf(sink,l,result);
  const a=new AbortController();a.abort();await assert.rejects(book.create(a.signal),{name:'AbortError'});
  assert.ok(sink.aborted&&!sink.closed);
});
