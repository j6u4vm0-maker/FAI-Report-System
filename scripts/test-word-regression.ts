// Uses the real Sample documents; DATABASE_URL must point to a disposable .tmp SQLite copy.
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { POST as previewWord, PUT as importWord } from '../src/app/api/fai-word/import/route';
import { checkedWordConfirmation } from '../src/lib/faiWordImportStorage';
import { getFullDatabase } from '../src/lib/dbService';
import { prisma } from '../src/lib/prisma';
import { parseAndComputeSpec, evaluateMeasurement } from '../src/lib/measurementJudgment';
import { standardItemIssues } from '../src/lib/reportLayout';
import { buildDocxMeasurementRows } from '../src/lib/exportDocxMeasurements';
import { buildReportXlsxBuffer } from '../src/lib/exportXlsx';
import { getReportSampleRows, sampleCountFromMoldCave } from '../src/lib/batchSamples';
import type { WordFaiConfirmation } from '../src/lib/faiWordImportStorage';

const samples = [
  {file:'1215A0587L-FAI-02.doc', count:8, keys:['3','4']},
  {file:'1415A0586L-峰浚-FAI-01.doc', count:16, keys:['2','4','5','6','7','8','12','13','16']},
  {file:'3.25X11.8-RED-FAI-04.doc', count:4, keys:[]},
  {file:'3102A0144-FAI-03.doc', count:5, keys:['2']},
  {file:'3276-0545-00-FAI-01.docx', count:13, keys:['2','5','6','7','8','10','11','12','13']},
  {file:'3418A1492-T-1050-FAI-07.doc', count:46, keys:['1','6','7','8','9','10','11','12','13','14','15','16','17','18','19','21','22','23','24','27','28','29','32','33','34','35','36','37','38','42','43']},
  {file:'3420A1114-T-815-FAI-07.doc', count:82, keys:['14','19','22','25','33','42','77','82']},
  {file:'85901001600-胡連-FAI-01.doc', count:4, keys:['2','3','4']},
];
const bounds: Record<string, Record<string, [number,number]>> = {
  '3276-0545-00-FAI-01.docx': {'7':[2.3,2.5], '11':[2.8,2.9]},
  '3418A1492-T-1050-FAI-07.doc': {'1':[36.9,37.1],'2':[.8,1],'8':[20.9,21.1],'13':[5.4,5.6],'38':[2.8,3],'40':[10.15,10.45]},
  '3420A1114-T-815-FAI-07.doc': {'55':[1.75,1.85]},
};
const request = (value: unknown)=>new Request('http://localhost/api/fai-word/import',{
  method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify(value),
});
async function main() {
  const testDb = path.resolve((process.env.DATABASE_URL??'').replace(/^file:/,''));
  assert.ok(testDb.startsWith(path.resolve('.tmp')+path.sep) && testDb.endsWith('.db'));
  const output = path.resolve('.tmp/word-regression');
  await mkdir(output,{recursive:true});
  const before = await prisma.$queryRaw`SELECT * FROM FaiReport ORDER BY id`;
  const results = [];
  const browserCases = [];
  let testedBounds = 0;
  for (const sample of samples) {
    const source = path.join('Sample',sample.file);
    const original = await readFile(source);
    const response = await previewWord(new Request('http://localhost/api/fai-word/import?fileName='+encodeURIComponent(sample.file),{method:'POST',body:new Uint8Array(original)}));
    const preview = await response.json() as WordFaiConfirmation;
    assert.equal(response.status,200,JSON.stringify(preview));
    assert.equal(preview.items.length,sample.count,sample.file);
    assert.deepEqual(preview.items.filter(item=>item.isKey).map(item=>item.label),sample.keys,sample.file+' keys');
    assert.equal(new Set(preview.items.map(item=>item.label)).size,preview.items.length);
    const working = structuredClone(preview);
    for (const [label,expected] of Object.entries(bounds[sample.file]??{})) {
      const item = preview.items.find(entry=>entry.label===label)!;
      assert.ok(/^2-/.test(item.spec),item.spec);
      const spec = parseAndComputeSpec(item.spec,null);
      assert.deepEqual([spec.lsl,spec.usl],expected,item.spec);
      for(const value of expected) assert.equal(evaluateMeasurement(String(value),spec,false),'OK');
      assert.equal(evaluateMeasurement(String(expected[0]-.01),spec,false),'NG');
      assert.equal(evaluateMeasurement(String(expected[1]+.01),spec,false),'NG');
      testedBounds++;
    }
    if (sample.file.startsWith('3.25')) {
      const second=working.items.find(item=>item.label==='2')!;
      const fourth=working.items.find(item=>item.label==='4')!;
      assert.deepEqual(second.change,{previousSpec:'3.25±0.05',symbol:'',note:'(1-6)'});
      assert.deepEqual(fourth.change,{previousSpec:'0.80±0.05',symbol:'',note:'(1-6-0)'});
      assert.equal(second.spec,'3.25+0.05/-0.02');
      assert.equal(fourth.spec,'0.80+0.10/-0.05');
      assert.equal(evaluateMeasurement('3.21',parseAndComputeSpec(second.change!.previousSpec,null),false),'OK');
      assert.equal(evaluateMeasurement('3.21',parseAndComputeSpec(second.spec,null),false),'NG');
      assert.equal(evaluateMeasurement('0.90',parseAndComputeSpec(fourth.change!.previousSpec,null),false),'NG');
      assert.equal(evaluateMeasurement('0.90',parseAndComputeSpec(fourth.spec,null),false),'OK');
      // These two triangle numbers are visible in the user-provided source screenshot.
      second.change!.symbol='6';fourth.change!.symbol='2';
      assert.ok(preview.warnings.filter(warning=>warning.includes('填寫 △')).length===2);
    }
    if (sample.file.startsWith('3420')) {
      const changed=working.items.find(item=>item.label==='78')!;
      assert.deepEqual(changed.change,{previousSpec:'1.40±0.05',symbol:'',note:'1-0-9'});
      assert.equal(changed.spec,'1.60±0.05');
      assert.equal(evaluateMeasurement('1.40',parseAndComputeSpec(changed.change!.previousSpec,null),false),'OK');
      assert.equal(evaluateMeasurement('1.40',parseAndComputeSpec(changed.spec,null),false),'NG');
      assert.ok(preview.warnings.some(warning=>warning.startsWith('原項次 78 ')&&warning.includes('填寫 △')));
      assert.equal(preview.items.find(item=>item.label==='17')!.spec,'8.10+0/-0.60)');
      assert.equal(parseAndComputeSpec('8.10+0/-0.60)',null).tolType,'custom','Unbalanced source parentheses must not be silently rewritten');
      assert.equal(preview.items.find(item=>item.label==='30')!.imageOnlySpec,true);
    }
    // Delete a blank row when present; otherwise delete a real row and verify its successors shift.
    const deleteLabel = working.items.find(item=>item.imageOnlySpec)?.label
      ?? [...working.items].reverse().find(item=>item.spec!=='外觀' && !item.change && !item.isKey && !/^2-/.test(item.spec))?.label
      ?? working.items.find(item=>item.spec!=='外觀' && !item.change)!.label;
    working.items=working.items.filter(item=>item.label!==deleteLabel);
    working.warnings=working.warnings.filter(warning=>!warning.startsWith(`原項次 ${deleteLabel} `));
    const db=await getFullDatabase();
    const existing=db.parts.find(part=>part.partName.normalize('NFKC').trim().toUpperCase()===preview.partName.normalize('NFKC').trim().toUpperCase());
    working.partId=existing?.id;working.presetId=db.settings.generalTolerancePresets[0]?.id??'gt_single_05';
    checkedWordConfirmation(working);
    if (working.moldCave==='0') assert.equal(sampleCountFromMoldCave(working.moldCave),undefined);
    const createdResponse=await importWord(request(working));
    const created=await createdResponse.json();
    assert.equal(createdResponse.status,201,JSON.stringify(created));
    const saved=await getFullDatabase();
    const part=saved.parts.find(entry=>entry.id===created.partId)!;
    const revision=part.revisions.find(entry=>entry.id===created.revisionId)!;
    assert.deepEqual(revision.items.map(item=>item.no),Array.from({length:revision.items.length},(_,i)=>i+1));
    assert.ok(!Object.values(revision.wordItemLabels!).includes(deleteLabel));
    assert.equal(revision.items[0].spec,'外觀');
    const keys:string[]=[];
    for(const item of revision.items.slice(1)) {
      const originalLabel=revision.wordItemLabels![item.id];
      const sourceItem=working.items.find(entry=>entry.label===originalLabel)!;
      assert.equal(item.spec,sourceItem.spec.trim());
      assert.equal(item.isKey,sourceItem.isKey===true);
      if(item.isKey) keys.push(originalLabel);
      if(sourceItem.change) {
        assert.equal(item.prevData!.spec,sourceItem.change.previousSpec);
        assert.equal(item.prevData!.note,sourceItem.change.note);
        assert.equal(item.revSymbol,sourceItem.change.symbol?'△'+sourceItem.change.symbol:'');
        assert.deepEqual(item.ecNums,sourceItem.change.symbol?[sourceItem.change.symbol]:[]);
        assert.equal(item.isChanged,true);
      }
    }
    assert.deepEqual(keys,sample.keys.filter(label=>label!==deleteLabel));
    const issues=standardItemIssues(revision,saved.settings.generalTolerancePresets[0]??null,saved.settings.tools);
    if(sample.file.startsWith('3420')) assert.ok(issues.length===1 && issues[0].includes('8.10+0/-0.60)'));
    else assert.deepEqual(issues,[],sample.file);
    assert.equal(revision.standardCompleted,false);
    const wordRows=buildDocxMeasurementRows(revision,null,0,4);
    const workbook=new ExcelJS.Workbook();
    await workbook.xlsx.load(await buildReportXlsxBuffer(part,revision,null,saved.settings.tools) as any);
    const sheet=workbook.worksheets[1];
    let detailHeader=0;
    sheet.eachRow(row=>{if(row.getCell(1).text==='No.'&&row.getCell(2).text.includes('Specification'))detailHeader=row.number;});
    assert.ok(detailHeader>0);
    const excelSampleRows = getReportSampleRows(revision);
    for(const [index,item] of revision.items.entries()) {
      const row=wordRows[index*4];
      if(item.isKey) assert.ok(row.includes('<w:bdr'),sample.file+' key '+item.no);
      if(item.revSymbol) assert.ok(row.includes(item.revSymbol),sample.file+' triangle '+item.no);
      const excelLabel=sheet.getCell(detailHeader+1+index*excelSampleRows,1).text;
      assert.equal(excelLabel,(item.isKey?`[${item.no}]`:String(item.no))+(item.revSymbol?'\n'+item.revSymbol:''));
    }
    const digest=(value:Buffer)=>createHash('sha256').update(value).digest('hex');
    assert.equal(digest(await readFile(source)),digest(original));
    browserCases.push({file:sample.file,preview,deleteLabel,confirmation:working});
    const result={file:sample.file,previewItems:preview.items.length,deletedOriginalItem:deleteLabel,
      savedStandardItems:revision.items.length,continuousNumbering:true,keysAfterDeletion:keys,
      twoPrefixCases:Object.keys(bounds[sample.file]??{}).length,changes:working.items.filter(item=>item.change).length,
      triangles:revision.items.map(item=>item.revSymbol).filter(Boolean),keyAndTriangleExport:true,
      remainingSourceIssues:issues,sourceUnchanged:true};
    results.push(result);console.log(JSON.stringify(result));
  }
  assert.deepEqual(await prisma.$queryRaw`SELECT * FROM FaiReport ORDER BY id`,before,'Existing reports must not change');
  await writeFile(path.join(output,'browser-cases.json'),JSON.stringify({db:{...await getFullDatabase(),parts:[]},cases:browserCases},null,2));
  await writeFile(path.join(output,'result.json'),JSON.stringify({templates:results.length,twoPrefixCases:testedBounds,results,reportRecordsUnchanged:true},null,2));
  assert.equal(results.length,8);assert.equal(testedBounds,9);
}
main().catch(error=>{console.error(error);process.exitCode=1}).finally(()=>prisma.$disconnect());
