import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { buildReportDocxBuffer } from '../src/lib/exportDocx';
import { getReportRevision } from '../src/lib/reportRecords';
import { BATCH_COLUMNS, writeSample } from '../src/lib/batchSamples';
import { wordRows, wordTexts } from './helpers/read007c';

async function main() {
  const { db, report } = JSON.parse(await readFile('.tmp/cavity80-verification/ui-fixture.json','utf8'));
  const part = db.parts.find((entry: {id:string}) => entry.id === report.partId);
  const original = getReportRevision(report);
  const output = '.tmp/five-by-four';
  await mkdir(output,{recursive:true});
  for (const count of [5,8,20,21,40,160]) {
    const revision = structuredClone(original);
    revision.items = revision.items.slice(0,2).map((item,index) => ({
      ...item, no:index+1, spec:'10±5', tool:'F', samples:[], isChanged:false,
      importedSpecChange:undefined, prevData:null, revSymbol:'', ecNums:[],
    }));
    revision.batches = BATCH_COLUMNS.map(column => column === 0
      ? { batchNo:'CASE-ONE',date:'2026/12/02',sampleCount:count } : {batchNo:'',date:''});
    revision.toolCodesByBatch = {F:['PROJECTOR-01','','','','']};
    for(const item of revision.items) for(let row=0;row<count;row++) {
      const value=row===count-1&&item.no===2?'99.99':(10+(row+1)/1000).toFixed(3);
      item.samples=writeSample(item.samples,0,row,value);
    }
    const doc=buildReportDocxBuffer(part,revision,report.snapshot.preset,report.snapshot.tools);
    await writeFile(`${output}/${count}.docx`,doc);
    const zip=await JSZip.loadAsync(doc);
    const xml=await zip.file('word/document.xml')!.async('string');
    const rows=wordRows(xml);
    const blocks=rows.map((cells,index)=>({cells,index,labels:wordTexts(cells[0]??'')}))
      .filter(entry=>entry.labels[0]==='1'&&entry.labels[1]==='樣品');
    assert.equal(blocks.length,Math.ceil(count/20),`${count} blocks`);
    for(const [blockIndex,block] of blocks.entries()) {
      assert.equal(block.cells.length,8,'5 sample columns');
      const start=blockIndex*20+1, end=Math.min(count,(blockIndex+1)*20);
      assert.equal(block.labels[2],start===end?String(end):`${start}–${end}`);
      for(let row=0;row<4;row++) for(let column=0;column<5;column++) {
        const sample=blockIndex*20+column*4+row;
        const actual=wordTexts(rows[block.index+row][column+3]).join('');
        assert.equal(actual,sample<count?(10+(sample+1)/1000).toFixed(3):'',`${count} sample ${sample+1}`);
      }
    }
    const red=rows.flat().find(cell=>wordTexts(cell).includes('99.99'));
    assert.ok(red?.includes('CC0000'));
    assert.ok(xml.includes('CASE-ONE')&&xml.includes('2026/12/02')&&xml.includes('PROJECTOR-01'));
  }
  const mixed=structuredClone(original);
  mixed.items=mixed.items.slice(0,1).map(item=>({...item,spec:'10±5',tool:'F',samples:[],isChanged:false,importedSpecChange:undefined,prevData:null,revSymbol:'',ecNums:[]}));
  mixed.batches=BATCH_COLUMNS.map(column=>column<2?{batchNo:`CASE-${column+1}`,date:'2026/12/02',sampleCount:column===0?5:4}:{batchNo:'',date:''});
  for(let row=0;row<5;row++) mixed.items[0].samples=writeSample(mixed.items[0].samples,0,row,`A${row+1}`);
  for(let row=0;row<4;row++) mixed.items[0].samples=writeSample(mixed.items[0].samples,1,row,`B${row+1}`);
  const mixedZip=await JSZip.loadAsync(buildReportDocxBuffer(part,mixed,report.snapshot.preset,report.snapshot.tools));
  const mixedXml=await mixedZip.file('word/document.xml')!.async('string');
  assert.ok(mixedXml.includes('CASE-1')&&mixedXml.includes('CASE-2'));
  for(let i=1;i<=5;i++) assert.equal((mixedXml.match(new RegExp(`>A${i}<`,'g'))??[]).length,1);
  for(let i=1;i<=4;i++) assert.equal((mixedXml.match(new RegExp(`>B${i}<`,'g'))??[]).length,1);
  console.log('Word 5, 8, 20, 21, 40, 160 samples and mixed cases verified.');
}
main().catch(error=>{console.error(error);process.exitCode=1});
