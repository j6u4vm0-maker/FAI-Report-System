import assert from 'node:assert/strict';
import { POST } from '../src/app/api/reports/route';
import { sampleCountFromMoldCave } from '../src/lib/batchSamples';
import { getFullDatabase } from '../src/lib/dbService';
import { prisma } from '../src/lib/prisma';
import { updatedSnapshot } from '../src/lib/reportSync';

async function main() {
  assert.match(process.env.DATABASE_URL ?? '', /^file:.*[/.]tmp[/\\].+\.db$/i);
  const db = await getFullDatabase();
  const part = db.parts.find(item => item.revisions.some(revision => revision.standardCompleted))!;
  const revision = part.revisions.find(item => item.standardCompleted)!;
  const { makeReportSnapshot } = await import('../src/lib/reportRecords');
  const previous = makeReportSnapshot(part, revision, db.settings);
  const next = makeReportSnapshot(part, { ...revision, moldCave: '80' }, db.settings);
  const synced = updatedSnapshot(previous, next);
  assert.equal(synced.revision.moldCave, '80');
  assert.equal(sampleCountFromMoldCave(synced.revision.moldCave), 80);
  assert.equal(sampleCountFromMoldCave('160'), 160);
  const response = await POST(new Request('http://localhost/api/reports', {
    method: 'POST', body: JSON.stringify({ partId: part.id, revisionId: revision.id, name: 'Cavity test' }),
  }));
  assert.equal(response.status, 201);
  const report = await response.json();
  assert.equal(report.measurements.batches[0].sampleCount, undefined);
  console.log('Cavity snapshot and separate sample count verified.');
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
