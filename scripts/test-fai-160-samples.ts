import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { wordRows, wordTexts } from './helpers/read007c';
import { BATCH_COLUMNS, getSampleIndex, readSample, writeSample, getReportSampleRows } from '../src/lib/batchSamples';
import { clearRevisionMeasurements } from '../src/lib/clearMeasurements';
import { buildReportDocxBuffer } from '../src/lib/exportDocx';
import { buildReportXlsxBuffer } from '../src/lib/exportXlsx';
import { computeBatchMeasurementStats } from '../src/lib/reportLayout';
import { getReportRevision } from '../src/lib/reportRecords';
import { POST, PATCH, GET } from '../src/app/api/reports/route';
import { prisma } from '../src/lib/prisma';
import { getFullDatabase } from '../src/lib/dbService';
import { applyCaseGridChanges, caseGridRevision } from '../src/lib/caseGrid';
import { readGridSample, writeGridSample } from '../src/lib/sampleGrid';

async function main() {
  assert.match(process.env.DATABASE_URL ?? '', /^file:.*[/.]tmp[/\\].+\.db$/i);
  const db = await getFullDatabase();
  const part = db.parts.find(entry => entry.revisions.some(rev => rev.standardCompleted && rev.items.length > 1))!;
  const standard = part.revisions.find(rev => rev.standardCompleted && rev.items.length > 1)!;
  const response = await POST(new Request('http://localhost/api/reports', { method:'POST', body:JSON.stringify({
    partId: part.id, revisionId: standard.id, name:'160 sample test',
  }) }));
  const report = await response.json();
  assert.equal(response.status, 201, JSON.stringify(report));
  report.measurements.batches = BATCH_COLUMNS.map(column => ({ batchNo:`CASE-${column+1}`,date:'2026/11/29',sampleCount:160 }));
  const samples = report.measurements.samplesByItem;
  const items = report.snapshot.revision.items;
  const indices = new Set<number>();
  for (const col of BATCH_COLUMNS) for (let row=0;row<160;row++) indices.add(getSampleIndex(col,row));
  assert.equal(indices.size,800);
  for (const item of items) {
    let values:string[] = [];
    for (const col of BATCH_COLUMNS) for (let row=0;row<160;row++) {
      const value = item.tool==='E' ? 'OK' : item.no===2 && col===4 && row===159 ? '999' : '7.00';
      values = writeSample(values,col,row,value);
    }
    samples[item.id] = values;
  }
  const saved = await PATCH(new Request('http://localhost/api/reports', {method:'PATCH',body:JSON.stringify({id:report.id,version:report.version,measurements:report.measurements})}));
  assert.equal(saved.status,200,JSON.stringify(await saved.json()));
  const loaded = await (await GET(new Request('http://localhost/api/reports?id='+report.id))).json();
  const rev = getReportRevision(loaded);
  assert.equal(getReportSampleRows(rev),160);
  assert.equal(readSample(rev.items[1].samples,4,159),'999');
  assert.equal(readSample(rev.items[1].samples,3,159),'7.00');
  const grid=caseGridRevision(rev,4);
  assert.equal(readGridSample(grid.items[1].samples,0,159),'999');
  grid.items[1].samples=writeGridSample(grid.items[1].samples,159,'998');
  const applied=applyCaseGridChanges(rev,grid,4);
  assert.equal(readSample(applied.items[1].samples,4,159),'998');
  assert.equal(readSample(applied.items[1].samples,3,159),'7.00');
  assert.ok(computeBatchMeasurementStats(rev,loaded.snapshot.preset)[4].ngQty > 0);
  const cleared=clearRevisionMeasurements(rev,4);
  assert.equal(readSample(cleared.items[1].samples,4,159),'');
  assert.equal(readSample(cleared.items[1].samples,3,159),'7.00');
  const docx=buildReportDocxBuffer(part,rev,loaded.snapshot.preset,loaded.snapshot.tools);
  const archive=await JSZip.loadAsync(docx);
  const xml=await archive.file('word/document.xml')!.async('string');
  const rows=wordRows(xml);
  const caseHeaders=rows.filter(row=>wordTexts(row[0]??'').join('').replace(/\s/g,'').startsWith('FAINO('));
  for (const col of BATCH_COLUMNS) assert.ok(caseHeaders.some(row=>row.some(cell=>wordTexts(cell).includes(`CASE-${col+1}`))));
  const ngCell=rows.flat().find(cell=>wordTexts(cell).includes('999'))!;
  assert.match(ngCell,/CC0000/);
  const ranges=rows.map(row=>wordTexts(row[0]??'')).filter(values=>values[0]==='2'&&values[1]==='樣品');
  assert.ok(ranges.some(values=>values[2]==='141–160'));
  const mixed=structuredClone(rev);
  mixed.batches[0].sampleCount=5;
  for(const item of mixed.items) for(let row=5;row<160;row++) item.samples=writeSample(item.samples,0,row,'');
  const mixedBuffer=buildReportDocxBuffer(part,mixed,loaded.snapshot.preset,loaded.snapshot.tools);
  await writeFile('.tmp/fai-mixed-160-check.docx', mixedBuffer);
  const mixedDoc=await JSZip.loadAsync(mixedBuffer);
  const mixedRows=wordRows(await mixedDoc.file('word/document.xml')!.async('string'));
  const mixedHeaders=mixedRows.filter(row=>wordTexts(row[0]??'').join('').replace(/\s/g,'').startsWith('FAINO('));
  assert.ok(mixedHeaders.some(row=>row.length===6&&wordTexts(row[1]).includes('CASE-1')));
  assert.ok(mixedHeaders.some(row=>row.length===2&&wordTexts(row[1]).includes('CASE-5')));
  assert.ok(mixedRows.flat().some(cell=>wordTexts(cell).includes('999')&&cell.includes('CC0000')));
  const xlsx=await buildReportXlsxBuffer(part,rev,loaded.snapshot.preset,loaded.snapshot.tools);
  const workbook=new ExcelJS.Workbook();
  await workbook.xlsx.load(xlsx as never);
  assert.ok(workbook.worksheets.some(sheet=>sheet.rowCount>=160));
  console.log('160 samples × 5 cases: separate storage, save, judgment, clear, Word red NG and Excel passed.');
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>prisma.$disconnect());
