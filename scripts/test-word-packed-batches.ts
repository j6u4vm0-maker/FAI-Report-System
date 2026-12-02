import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { buildReportDocxBuffer } from '../src/lib/exportDocx';
import { getReportRevision } from '../src/lib/reportRecords';
import { BATCH_COLUMNS, writeSample } from '../src/lib/batchSamples';
import { wordRows, wordTexts } from './helpers/read007c';

async function main() {
  const {db,report}=JSON.parse(await readFile('.tmp/cavity80-verification/ui-fixture.json','utf8'));
  const part=db.parts.find((p:{id:string})=>p.id===report.partId);
  const original=getReportRevision(report);
  await mkdir('.tmp/packed-word',{recursive:true});
  for(const counts of [[5,4,4,4],[5,5],[5,5,5],[8,4,4],[20,4],[21,4],[160],[1,1,1,1,1]]) {
    const rev=structuredClone(original);
    rev.items=rev.items.slice(0,2).map((item,i)=>({...item,no:i+1,spec:'10±1',tool:'F',samples:[],isChanged:false,prevData:null,importedSpecChange:undefined,revSymbol:'',ecNums:[]}));
    rev.batches=BATCH_COLUMNS.map(col=>counts[col]?{batchNo:`CASE-${col+1}`,date:`2026/12/0${col+1}`,sampleCount:counts[col]}:{batchNo:'',date:''});
    rev.toolCodesByBatch={F:BATCH_COLUMNS.map(col=>counts[col]?`TOOL-${col+1}`:'')};
    for(const item of rev.items) for(let col=0;col<counts.length;col++) for(let row=0;row<counts[col];row++) {
      item.samples=writeSample(item.samples,col,row,item.no===2&&col===0&&row===counts[col]-1?'99.99':(10+col/10+(row+1)/10000).toFixed(4));
    }
    const name=counts.join('-');
    const doc=buildReportDocxBuffer(part,rev,report.snapshot.preset,report.snapshot.tools);
    await writeFile(`.tmp/packed-word/${name}.docx`,doc);
    const zip=await JSZip.loadAsync(doc);
    const xml=await zip.file('word/document.xml')!.async('string');
    const rows=wordRows(xml);
    const heads=rows.filter(row=>wordTexts(row[0]??'').join('').replace(/\s/g,'').startsWith('FAINO('));
    for(let col=0;col<counts.length;col++) {
      const occurrences=heads.filter(row=>row.some(cell=>wordTexts(cell).includes(`CASE-${col+1}`)));
      assert.ok(occurrences.length>=Math.ceil(counts[col]/20),name+' case '+col);
      const headCell=occurrences[0].find(cell=>wordTexts(cell).includes(`CASE-${col+1}`))!;
      const width=Math.ceil(Math.min(counts[col],20)/4);
      if(width>1) assert.match(headCell,new RegExp(`w:gridSpan w:val="${width}"`));
      assert.ok(xml.includes(`TOOL-${col+1}`));
    }
    for(let col=0;col<counts.length;col++) for(let row=0;row<counts[col];row++){
      const value=(10+col/10+(row+1)/10000).toFixed(4);
      assert.equal(rows.flat().filter(cell=>wordTexts(cell).includes(value)).length,col===0&&row===counts[col]-1?1:2,name+' '+col+' '+row);
    }
    const red=rows.flat().find(cell=>wordTexts(cell).includes('99.99'));
    assert.ok(red?.includes('CC0000'));
    if(name==='5-4-4-4'){
      const data=rows.find(row=>wordTexts(row[0]??'')[0]==='1'&&row.length===8)!;
      assert.deepEqual(data.slice(3).map(cell=>wordTexts(cell).join('')),['10.0001','10.0005','10.1001','10.2001','10.3001']);
    }
  }
  console.log('Packed Word batches: headers, sample positions, 1–160 pcs, mixed batches and NG verified.');
}
main().catch(error=>{console.error(error);process.exitCode=1});
