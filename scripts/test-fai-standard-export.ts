// DATABASE_URL must reference an isolated copy of the Word regression SQLite database.
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';
import { prisma } from '../src/lib/prisma';
import { getFullDatabase } from '../src/lib/dbService';
import { POST as exportWord } from '../src/app/api/fai-word/export/route';
import { POST as previewWord } from '../src/app/api/fai-word/import/route';
import { checkedWordConfirmation, createWordFaiImport } from '../src/lib/faiWordImportStorage';
import { buildFaiStandardDocx } from '../src/lib/exportFaiStandardDocx';
import { parseAndComputeSpec } from '../src/lib/measurementJudgment';

const request=(value:unknown)=>new Request('http://localhost/api/fai-word/export',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(value)});
const preview=async(buffer:Buffer)=>{
  const response=await previewWord(new Request('http://localhost/api/fai-word/import?fileName=export.docx',{method:'POST',body:new Uint8Array(buffer)}));
  const data=await response.json();assert.equal(response.status,200,JSON.stringify(data));return data;
};
async function main(){
  const dbPath=path.resolve((process.env.DATABASE_URL??'').replace(/^file:/,''));
  assert.ok(dbPath.startsWith(path.resolve('.tmp')+path.sep)&&dbPath.endsWith('.db'));
  const {cases}=JSON.parse(await readFile('.tmp/word-regression/browser-cases.json','utf8'));
  const db=await getFullDatabase();
  const reportsBefore=await prisma.$queryRaw`SELECT * FROM FaiReport ORDER BY id`;
  assert.equal((await exportWord(request({}))).status,400);
  assert.equal((await exportWord(request({partId:'missing',revisionId:'missing'}))).status,404);
  const output=path.resolve('.tmp/fai-word-export/api');await mkdir(output,{recursive:true});
  const results=[];
  for(const entry of cases){
    const revisionId=entry.confirmation.id;
    const part=db.parts.find(part=>part.revisions.some(revision=>revision.id===revisionId))!;
    const revision=part.revisions.find(revision=>revision.id===revisionId)!;
    assert.ok(part&&revision,entry.file);
    const preset=db.settings.generalTolerancePresets.find(preset=>preset.id===revision.generalTolPresetId)??null;
    const response=await exportWord(request({partId:part.id,revisionId}));
    assert.equal(response.status,200);
    assert.ok(response.headers.get('content-type')!.includes('wordprocessingml'));
    const buffer=Buffer.from(await response.arrayBuffer());
    await writeFile(path.join(output,part.partName.replace(/[\\/:*?"<>|]/g,'_')+'.docx'),buffer);
    const zip=await JSZip.loadAsync(buffer);
    assert.ok(!zip.file('word/media/image2.png'),'Do not copy original signatures');
    assert.ok(!zip.file('word/media/image3.png'),'Do not copy original sample images');
    const xml=await zip.file('word/document.xml')!.async('string');
    for(const value of ['C106122102','2017/12/25','Q-01-021','Q-05-148'])assert.ok(!xml.includes(value),'Original sample data leaked: '+value);
    const data=await preview(buffer);
    assert.equal(data.items.length,revision.items.length);
    for(const[index,item]of revision.items.entries()){
      const restored=data.items[index];
      assert.equal(restored.label,String(item.no));
      assert.equal(restored.spec,parseAndComputeSpec(item.spec,preset).displaySpec);
      assert.equal(restored.tool,item.tool);assert.equal(restored.isKey,item.isKey);
      assert.deepEqual(restored.marks,{revSymbol:item.revSymbol,ecNums:item.ecNums,isChanged:item.isChanged});
      if(item.prevData?.spec){
        assert.equal(restored.change.previousSpec,parseAndComputeSpec(item.prevData.spec,preset).displaySpec);
        assert.equal(restored.change.previousTool,item.prevData.tool);
        assert.equal(restored.change.note,item.prevData.note??'');
      }
    }
    checkedWordConfirmation({...data,presetId:revision.generalTolPresetId});
    assert.equal(data.partName,part.partName);assert.equal(data.drawingNo,part.drawingNo);
    assert.equal(data.moldCave,revision.moldCave??'');
    const result={file:entry.file,items:revision.items.length,exportAndReimport:true,keyFlags:true,changeMetadata:true,blankMeasurements:true};
    results.push(result);console.log(JSON.stringify(result));
  }
  // Auxiliary fields must preserve multiple historical marks and a previous tool, without changing the Word format.
  const example=cases.find((entry:any)=>entry.file.startsWith('3276'));
  const part=db.parts.find(part=>part.revisions.some(revision=>revision.id===example.confirmation.id))!;
  const revision=structuredClone(part.revisions.find(revision=>revision.id===example.confirmation.id)!);
  revision.items[1]={...revision.items[1],revSymbol:'△2 △6',ecNums:['2','6'],isChanged:false,prevData:null};
  revision.items[2]={...revision.items[2],revSymbol:'△3',ecNums:['3'],isChanged:true,
    prevData:{spec:revision.items[2].spec,tool:'M',samples:[],note:'same dimension, different previous tool'}};
  revision.ecSymbols=[{num:'2',isCurrentChange:false,ecnNo:'',date:'',note:''},{num:'6',isCurrentChange:false,ecnNo:'',date:'',note:''},{num:'3',isCurrentChange:true,ecnNo:'',date:'',note:''}];
  const special=buildFaiStandardDocx(part,revision,null);
  const restored=await preview(special);
  assert.deepEqual(restored.items[1].marks,{revSymbol:'△2 △6',ecNums:['2','6'],isChanged:false});
  assert.equal(restored.items[2].change.previousTool,'M');
  assert.deepEqual(restored.currentEcNums,['3']);
  // Editing a visible Word dimension invalidates its auxiliary copy; the new cell value wins.
  const archive=await JSZip.loadAsync(special);
  const original=await archive.file('word/document.xml')!.async('string');
  const visible=revision.items[3].spec;
  const escaped=visible.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  assert.ok(original.includes('>'+escaped+'</w:t>'));
  archive.file('word/document.xml',original.replace('>'+escaped+'</w:t>','>99.00±0.10</w:t>'));
  const edited=await preview(await archive.generateAsync({type:'nodebuffer'}));
  assert.equal(edited.items[3].spec,'99.00±0.10');
  assert.deepEqual(await getFullDatabase(),db,'Export must not mutate drawing standards');
  assert.deepEqual(await prisma.$queryRaw`SELECT * FROM FaiReport ORDER BY id`,reportsBefore,'Export must not mutate measurements');
  const imported=await createWordFaiImport(checkedWordConfirmation({...restored,partId:part.id,presetId:revision.generalTolPresetId}));
  const after=await getFullDatabase();
  const saved=after.parts.find(entry=>entry.id===imported.partId)!.revisions.find(entry=>entry.id===imported.revisionId)!;
  assert.equal(saved.items[1].isChanged,false);
  assert.deepEqual(saved.items[1].ecNums,['2','6']);
  assert.equal(saved.items[2].prevData!.tool,'M');
  assert.deepEqual(saved.ecSymbols!.filter(symbol=>symbol.isCurrentChange).map(symbol=>symbol.num),['3']);
  assert.deepEqual(await prisma.$queryRaw`SELECT * FROM FaiReport ORDER BY id`,reportsBefore);
  await writeFile(path.join(output,'result.json'),JSON.stringify({templates:results.length,results,multipleHistoricalMarks:true,previousTool:true,visibleWordEditsWin:true,databaseUnchanged:true},null,2));
}
main().catch(error=>{console.error(error);process.exitCode=1}).finally(()=>prisma.$disconnect());
