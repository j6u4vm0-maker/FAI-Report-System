import assert from 'node:assert/strict';
import { gridSampleRow, sampleGridBlocks, fillAppearanceCounts, appearanceCounts, readGridSample, writeGridSample, SAMPLE_GRID_ROWS, SAMPLE_GRID_COLUMNS } from '../src/lib/sampleGrid';
import { getSampleIndex, readSample, writeSample } from '../src/lib/batchSamples';

for (const count of [1,4,5,6,19,20,21,40,60,80,81,160,161]) {
  const blocks = sampleGridBlocks(count);
  const seen = new Set<number>();
  for (const block of blocks) for (let column = 0; column < block.columns; column++) for (let row = 0; row < SAMPLE_GRID_ROWS; row++) {
    const index = gridSampleRow(block.start, row, column);
    if (index >= block.end) continue;
    assert.ok(!seen.has(index));seen.add(index);
  }
  assert.deepEqual([...seen].sort((a,b)=>a-b),Array.from({length:count},(_,i)=>i));
}
assert.equal(SAMPLE_GRID_ROWS,4);
assert.equal(SAMPLE_GRID_COLUMNS,5);
assert.deepEqual(Array.from({length:SAMPLE_GRID_ROWS},(_,row)=>Array.from({length:SAMPLE_GRID_COLUMNS},(_,column)=>gridSampleRow(0,row,column)+1)),[
  [1,5,9,13,17],[2,6,10,14,18],[3,7,11,15,19],[4,8,12,16,20],
]);
assert.deepEqual(sampleGridBlocks(80).map(block=>[block.start+1,block.end]),[[1,20],[21,40],[41,60],[61,80]]);
let samples: string[] = [];
samples=writeSample(samples,0,9,'NG');samples=writeSample(samples,0,49,'NG');
samples=writeSample(samples,4,79,'OTHER CASE');
const updated=fillAppearanceCounts(samples,0,80,78,2);
assert.deepEqual(appearanceCounts(updated,0,80),{ok:78,ng:2,unfilled:0});
assert.equal(readSample(updated,0,9),'NG');assert.equal(readSample(updated,0,49),'NG');
assert.equal(readSample(updated,4,79),'OTHER CASE');
assert.equal(updated[getSampleIndex(4,79)],samples[getSampleIndex(4,79)]);
assert.deepEqual(appearanceCounts(fillAppearanceCounts([],0,80,80,0),0,80),{ok:80,ng:0,unfilled:0});
assert.deepEqual(appearanceCounts(fillAppearanceCounts([],0,80,0,80),0,80),{ok:0,ng:80,unfilled:0});
for(const [ok,ng]of [[78,1],[-1,81],[79.5,.5]])assert.throws(()=>fillAppearanceCounts([],0,80,ok,ng));
assert.throws(()=>fillAppearanceCounts(samples,0,20,20,0),/超過/);
const extended = fillAppearanceCounts(writeGridSample(samples,159,'NG'),0,160,157,3);
assert.deepEqual(appearanceCounts(extended,0,160),{ok:157,ng:3,unfilled:0});
assert.equal(readGridSample(extended,0,159),'NG');
assert.equal(readSample(extended,4,79),'OTHER CASE');
assert.deepEqual(sampleGridBlocks(161,8,8),[{start:160,end:161,columns:1}]);
console.log(JSON.stringify({grid:'4 rows x 5 columns',sampleBoundaries:[5,20,21,80,81,160,161],bulkAppearanceCounts:true,preservesExistingNGLocations:true,otherCasesUnchanged:true}));
