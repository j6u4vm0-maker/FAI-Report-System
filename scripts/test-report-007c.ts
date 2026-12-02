import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';
import { buildReportDocxBuffer } from '../src/lib/exportDocx';
import { getReportRevision } from '../src/lib/reportRecords';
import { BATCH_COLUMNS, readSample, writeSample } from '../src/lib/batchSamples';
import { formatPinGaugeSample } from '../src/lib/pinGauge';
import { evaluateMeasurement, parseAndComputeSpec } from '../src/lib/measurementJudgment';
import { computeBatchMeasurementStats, specificationForBatch, usesVisualEntry } from '../src/lib/reportLayout';
import { POST as previewWord } from '../src/app/api/fai-word/import/route';
import { POST as exportReport } from '../src/app/api/export/[format]/route';
import { read007cMeasurements, wordRows, wordTexts } from './helpers/read007c';
import type { FaiHistoryEntry, Revision, ToolDefinition } from '../src/types/fai';

async function main() {
  const { db, report } = JSON.parse(await readFile('.tmp/cavity80-verification/ui-fixture.json', 'utf8'));
  const part = db.parts.find((part: any) => part.id === report.partId);
  const revision = getReportRevision(report);
  revision.toolCodesByBatch = { F: ['PROJ-001','PROJ-002','PROJ-003','PROJ-004','F&<005>'], C: ['CAL-001','','','',''] };
  const preset = report.snapshot.preset;
  const tools = report.snapshot.tools as ToolDefinition[];
  const output = path.resolve('.tmp/report-007c'); await mkdir(output, { recursive: true });
  const history: FaiHistoryEntry[] = [{ id:'test-history',faiNo:'C115062401',date:'2026/06/25',content:'尺寸量測',fileName:'7004A0580-FAI',projectNo:'RD-007C',inspector:'TEST QC',confirmer:'TEST',sampleSign:'TEST' }];
  const cases: Array<{ name: string; revision: Revision; tools: ToolDefinition[]; legacy?: boolean }> = [{ name:'7004A0580-80pcs',revision,tools }];
  const short = structuredClone(revision);
  short.batches = BATCH_COLUMNS.map((column) => ({ batchNo: `CASE-${column+1}`, date:'2026/11/29',sampleCount:5 }));
  short.items = short.items.slice(0,5).map((item,index) => ({ ...item, no:index+1, samples:[], prevData:null, importedSpecChange:undefined, isChanged:false,revSymbol:'',ecNums:[] }));
  short.items[1] = { ...short.items[1], spec:'12±0.50',tool:'P' };
  short.items[2] = { ...short.items[2], spec:'12±0.50',tool:'C',isChanged:true,revSymbol:'△3',ecNums:['3'],
    prevData:{spec:'12±0.20',tool:'C',samples:[],note:'test previous versus current'},
    importedSpecChange:{previousSpec:'12±0.20',symbol:'3',note:'test previous versus current',batchVersions:['previous','current','current','current','current']} };
  short.items[3] = { ...short.items[3], spec:'10±1',tool:'G' };
  short.items[4] = { ...short.items[4], spec:'10±1',tool:'P' };
  short.toolCodesByBatch = { C:['C-01','C-02','C-03','C-04','C-05'],P:['P-01','P-02','P-03','P-04','P-05'],G:['G-01','G-02','G-03','G-04','G-05'],E:['E-01','','','',''] };
  for (const item of short.items) for (const column of BATCH_COLUMNS) for(let row=0;row<5;row++) {
    const value = item.no===1 ? 'OK' : item.no===2 ? JSON.stringify({mode:'pinGaugeNumbers',go:'11.50',noGo:column===4&&row===4?'12.60':'12.50'})
      : item.no===3 ? '12.40' : item.no===4 ? '10.00' : JSON.stringify({mode:'pinGauge',go:'pass',noGo:column===3&&row===4?'pass':'fail'});
    item.samples=writeSample(item.samples,column,row,value);
  }
  const customTools=[...tools,{code:'G',name:'Gauge 自訂量具',decimals:2}];
  cases.push({name:'5pcs-pin-and-changes',revision:short,tools:customTools});
  cases.push({name:'legacy-pin-and-changes',revision:structuredClone(short),tools:customTools,legacy:true});
  const summaries=[];
  for(const test of cases) {
    const buffer=buildReportDocxBuffer(part,test.revision,preset,test.tools,!!test.legacy,history,'007C REPORT TEST','MOLD-007C','80');
    await writeFile(path.join(output,test.name+'.docx'),buffer);
    const archive=await JSZip.loadAsync(buffer);
    const xml=await archive.file('word/document.xml')!.async('string');
    assert.ok(!xml.includes('{{'),'All template fields must be filled');
    assert.ok(xml.includes('MOLD-007C')&&xml.includes('007C REPORT TEST')&&xml.includes('RD-007C'));
    const headers=wordRows(xml).filter((cells)=>wordTexts(cells[0]).join('').replace(/\s/g,'').startsWith('FAINO('));
    assert.ok(headers.length>0);
    for(const cells of headers)for(const c of BATCH_COLUMNS)assert.equal(wordTexts(cells[c+1]).join(''),test.revision.batches[c].batchNo);
    const dates=wordRows(xml).filter((cells)=>wordTexts(cells[0]).join('').startsWith('DATE'));
    for(const cells of dates)for(const c of BATCH_COLUMNS)assert.equal(wordTexts(cells[c+1]).join(''),test.revision.batches[c].date);
    for(const [code,values]of Object.entries(test.revision.toolCodesByBatch??{})) {
      const cells=wordRows(xml).find((cells)=>cells.length===7&&wordTexts(cells[0]).join('')===code);
      assert.ok(cells,code+' instrument header');
      for(const c of BATCH_COLUMNS)assert.equal(wordTexts(cells[c+2]).join(''),values[c]??'');
    }
    const measurements=read007cMeasurements(xml);
    let nonempty=0,ng=0;
    for(const cell of measurements) {
      const item=test.revision.items.find((item)=>item.no===cell.no)!;
      const raw=readSample(item.samples,cell.column,cell.sample-1);
      const spec=parseAndComputeSpec(specificationForBatch(item,cell.column),preset,!!test.legacy);
      assert.equal(cell.text,formatPinGaugeSample(raw,spec),test.name+': '+JSON.stringify({no:cell.no,c:cell.column,sample:cell.sample}));
      const judgment=evaluateMeasurement(raw,spec,usesVisualEntry(item),!!test.legacy,item.tool);
      if(raw)nonempty++;
      if(judgment==='NG'){assert.ok(cell.xml.includes('w:val="CC0000"'));ng++;}
      else if(judgment==='OK')assert.ok(!cell.xml.includes('w:val="CC0000"'));
    }
    assert.equal(nonempty,test.name==='7004A0580-80pcs'?5200:125);
    const unique=new Set(measurements.map((cell)=>[cell.no,cell.column,cell.sample].join(':')));
    assert.equal(unique.size,measurements.length,'No duplicate sample locations');
    const stats=computeBatchMeasurementStats(test.revision,preset,!!test.legacy);
    const total=wordRows(xml).find(cells=>wordTexts(cells[0]).join('').includes('Measurement Q'))!;
    for(const c of BATCH_COLUMNS)assert.equal(wordTexts(total[c+1]).join(''),String(stats[c].totalQty));
    if(test.name==='7004A0580-80pcs') {
      assert.equal(measurements.length,5200);
      assert.ok(measurements.find(cell=>cell.no===2&&cell.column===4&&cell.sample===80)!.xml.includes('CC0000'));
      const imported=await previewWord(new Request('http://localhost/api/fai-word/import?fileName=report.docx',{method:'POST',body:new Uint8Array(buffer)}));
      const data=await imported.json();assert.equal(imported.status,200,JSON.stringify(data));assert.equal(data.items.length,13,'Repeated sample ranges must merge back to 13 standards');
    }else{
      assert.ok(measurements.find(cell=>cell.no===3&&cell.column===0&&cell.sample===1)!.xml.includes('CC0000'));
      assert.ok(!measurements.find(cell=>cell.no===3&&cell.column===1&&cell.sample===1)!.xml.includes('CC0000'));
    }
    summaries.push({name:test.name,nonempty,redNGCells:ng,headerGroups:headers.length});
  }
  // The actual export endpoint must produce the same filled 007C document.
  const response=await exportReport(new Request('http://localhost/api/export/docx',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({part,rev:short,preset,tools:customTools,reportKey:'_TEST007C',history,historyNotes:'007C REPORT TEST',moldNo:'MOLD-007C',moldCave:'80'})}),{params:Promise.resolve({format:'docx'})});
  assert.equal(response.status,200);
  const api=await JSZip.loadAsync(await response.arrayBuffer());
  assert.equal(read007cMeasurements(await api.file('word/document.xml')!.async('string')).filter(cell=>cell.text).length,125);
  // History overflow must preserve every entry rather than discarding entries after the cover capacity.
  const longHistory=Array.from({length:14},(_,index)=>({...history[0],id:String(index),faiNo:'HISTORY-'+index}));
  const withHistory=await JSZip.loadAsync(buildReportDocxBuffer(part,short,preset,customTools,false,longHistory));
  const historyXml=await withHistory.file('word/document.xml')!.async('string');
  for(let index=0;index<14;index++)assert.ok(historyXml.includes('>HISTORY-'+index+'</w:t>'));
  await writeFile(path.join(output,'result.json'),JSON.stringify({summaries,apiFilledExport:true,historyOverflow:true},null,2));
  console.log(JSON.stringify({summaries,apiFilledExport:true,historyOverflow:true}));
}
main().catch(error=>{console.error(error);process.exitCode=1});
