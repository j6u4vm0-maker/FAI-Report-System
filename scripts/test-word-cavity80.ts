// Run with tsx and DATABASE_URL pointing to a disposable SQLite copy under .tmp.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { prisma } from '../src/lib/prisma';
import { POST as previewWord, PUT as importWord } from '../src/app/api/fai-word/import/route';
import { POST as createReport, PATCH as saveReport } from '../src/app/api/reports/route';
import { POST as exportReport } from '../src/app/api/export/[format]/route';
import { getFullDatabase, saveFullDatabase } from '../src/lib/dbService';
import { parseWordFai } from '../src/lib/faiWordImport';
import { checkedWordConfirmation } from '../src/lib/faiWordImportStorage';
import { getReportRevision } from '../src/lib/reportRecords';
import { readReport } from '../src/lib/reportStorage';
import { reportCompletionIssues } from '../src/lib/reportCompletion';
import { clearRevisionMeasurements } from '../src/lib/clearMeasurements';
import { computeBatchMeasurementStats, standardItemIssues } from '../src/lib/reportLayout';
import { parseAndComputeSpec, evaluateMeasurement } from '../src/lib/measurementJudgment';
import { BATCH_COLUMNS, LEGACY_SAMPLE_INDEX_BOUNDARY, getSampleIndex, readSample, writeSample, normalizeSampleCount, getReportSampleRows } from '../src/lib/batchSamples';
import type { MeasurementReport } from '../src/types/fai';
import { read007cMeasurements } from './helpers/read007c';

const jsonRequest = (url: string, method: string, value: unknown) => new Request('http://localhost' + url,
  { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(value) });

async function main() {
  const testDb = path.resolve((process.env.DATABASE_URL ?? '').replace(/^file:/, ''));
  const tempRoot = path.resolve('.tmp') + path.sep;
  assert.ok(testDb.startsWith(tempRoot) && testDb.endsWith('.db'), 'Requires an isolated .tmp database');
  const beforeReports = await prisma.$queryRaw`SELECT * FROM FaiReport ORDER BY id`;
  const source = path.resolve('Sample/7004A0580(溫州杰爾德)-FAI-02.doc');
  const original = await readFile(source);
  const hash = (value: Buffer) => createHash('sha256').update(value).digest('hex');
  const response = await previewWord(new Request('http://localhost/api/fai-word/import?fileName=' + encodeURIComponent(path.basename(source)),
    { method: 'POST', body: new Uint8Array(original) }));
  const preview = await response.json();
  assert.equal(response.status, 200, JSON.stringify(preview));
  assert.equal(preview.partName, '7004A0580');
  assert.equal(preview.moldNo, 'OD-178');
  assert.equal(preview.moldCave, '80');
  assert.equal(preview.items.length, 13);
  assert.equal(preview.items.reduce((sum: number, item: any) => sum + item.sourceCount, 0), 37);
  assert.deepEqual(preview.items.map((item: any) => item.label), Array.from({ length: 13 }, (_, i) => String(i + 1)));
  for (const item of preview.items) {
    const spec = parseAndComputeSpec(item.spec, null);
    assert.notEqual(spec.tolType, 'custom', item.spec);
    if (item.tool !== 'E') {
      assert.equal(evaluateMeasurement(String(spec.lsl), spec, false), 'OK');
      assert.equal(evaluateMeasurement(String(spec.usl), spec, false), 'OK');
      assert.equal(evaluateMeasurement(String(spec.usl! + .01), spec, false), 'NG');
    }
  }
  assert.equal(LEGACY_SAMPLE_INDEX_BOUNDARY, 80);
  assert.equal(normalizeSampleCount(80), 80);
  assert.equal(normalizeSampleCount(81), undefined);
  const indices = new Set<number>();
  for (const c of BATCH_COLUMNS) for (let r = 0; r < 80; r++) {
    const index = getSampleIndex(c, r);
    if (r < 20) assert.equal(index, r < 4 ? c * 4 + r : 20 + c * 16 + r - 4, 'Old indices must not move');
    assert.ok(!indices.has(index), 'Sample indices must be unique');
    indices.add(index);
  }
  assert.equal(indices.size, 400);
  assert.equal(Math.max(...indices), 399);
  let legacy = Array.from({ length: 100 }, (_, i) => String(i));
  const extended = writeSample(legacy, 4, 79, '80th');
  assert.deepEqual(extended.slice(0, 100), legacy);
  assert.equal(readSample(extended, 4, 79), '80th');

  // Duplicate safety, design changes and boxed key flags survive grouping.
  const fakeTables = [{ rows: [
    ['Part No. 品名', 'TEST'], ['Drawing No. 圖號', 'KKC-TEST'], ['FAI NO. 案號 Date 日期'],
  ] }, { rows: [
    ['FAI - Dimension Measurements'], ['Part No. 品名', 'TEST'],
    ['No.', 'Specification 規格值', 'Tool 工具', 'Dimension Measurement'],
    ['1', '0.80±0.05\n0.80+0.10/-0.05\n△2 (1-6-0)', 'F'],
    ['1', '0.80±0.05\n0.80+0.10/-0.05\n△2 (1-6-0)', 'F'],
  ], keyRows: [false, false, false, false, true] }];
  const changed = parseWordFai(fakeTables).items[0];
  assert.equal(changed.sourceCount, 2);
  assert.equal(changed.isKey, true);
  assert.deepEqual(changed.change, { previousSpec: '0.80±0.05', symbol: '2', note: '(1-6-0)' });
  assert.equal(evaluateMeasurement('0.90', parseAndComputeSpec(changed.spec, null), false), 'OK');
  assert.equal(evaluateMeasurement('0.90', parseAndComputeSpec(changed.change!.previousSpec, null), false), 'NG');
  const conflict = structuredClone(fakeTables);
  conflict[1].rows[4][2] = 'C';
  assert.throws(() => parseWordFai(conflict), /無法合併/);
  conflict[1].rows[4][2] = 'F'; conflict[1].rows[4][1] = '0.80±0.06';
  assert.throws(() => parseWordFai(conflict), /無法合併/);

  let db = await getFullDatabase();
  const existing = db.parts.find((part) => part.partName === preview.partName);
  const confirmation = checkedWordConfirmation({ ...preview, partId: existing?.id,
    presetId: db.settings.generalTolerancePresets[0]?.id ?? 'gt_single_05' });
  assert.throws(() => checkedWordConfirmation({ ...confirmation, moldCave: '81' }), /0～80/);
  const importedResponse = await importWord(jsonRequest('/api/fai-word/import', 'PUT', confirmation));
  const imported = await importedResponse.json();
  assert.equal(importedResponse.status, 201, JSON.stringify(imported));
  assert.deepEqual(await prisma.$queryRaw`SELECT * FROM FaiReport ORDER BY id`, beforeReports, 'Standard-only import must not modify reports');
  const repeated = await importWord(jsonRequest('/api/fai-word/import', 'PUT', confirmation));
  assert.deepEqual(await repeated.json(), imported, 'Confirmation retries must not create another revision');
  db = await getFullDatabase();
  const part = db.parts.find((entry) => entry.id === imported.partId)!;
  const revision = part.revisions.find((entry) => entry.id === imported.revisionId)!;
  assert.equal(revision.moldCave, '80');
  assert.equal(revision.items.length, 13);
  assert.deepEqual(revision.items.map((item) => item.no), Array.from({ length: 13 }, (_, i) => i + 1));
  assert.equal(revision.items[0].spec, '外觀');
  const preset = db.settings.generalTolerancePresets.find((entry) => entry.id === revision.generalTolPresetId) ?? null;
  assert.deepEqual(standardItemIssues(revision, preset, db.settings.tools), []);
  revision.standardCompleted = true;
  await saveFullDatabase(db, db.writeVersion!);
  db = await getFullDatabase();
  assert.equal(db.parts.find((entry) => entry.id === part.id)!.revisions.find((entry) => entry.id === revision.id)!.moldCave, '80');

  const createdResponse = await createReport(jsonRequest('/api/reports', 'POST', { partId: part.id, revisionId: revision.id, name: 'TEST-80CAVITIES' }));
  let report: MeasurementReport = await createdResponse.json();
  assert.equal(createdResponse.status, 201, JSON.stringify(report));
  assert.equal(report.status, 'draft');
  assert.equal(report.snapshot.moldNo, 'OD-178');
  assert.equal(report.snapshot.moldCave, '80');
  assert.equal(report.measurements.batches[0].sampleCount, 80);
  assert.ok(report.measurements.batches.slice(1).every((batch) => batch.sampleCount === undefined), 'Unused columns must stay inactive');
  assert.deepEqual(report.measurements.samplesByItem, {}, 'New report must have no imported measurements');
  report.measurements.batches = BATCH_COLUMNS.map((c) => ({ batchNo: 'C11506240' + (c + 1), date: '2026/06/25', sampleCount: 80 }));
  const expected: string[][][] = [];
  for (const [index, item] of revision.items.entries()) {
    const spec = parseAndComputeSpec(item.spec, preset);
    let samples: string[] = [];
    expected[index] = [];
    for (const c of BATCH_COLUMNS) {
      expected[index][c] = [];
      for (let r = 0; r < 80; r++) {
        // Unique precision encodes item/case/cavity, so cross-column mixing is detectable.
        const value = item.tool === 'E' ? 'OK' : (spec.nominal! + (c * 80 + r + 1) / 100000).toFixed(5);
        expected[index][c][r] = value;
        samples = writeSample(samples, c, r, value);
      }
    }
    report.measurements.samplesByItem[item.id] = samples;
  }
  // Explicit NG at the last cavity, last case; it must be red in both exports.
  const ngItem = revision.items[1];
  const ngValue = String(parseAndComputeSpec(ngItem.spec, preset).usl! + 1);
  report.measurements.samplesByItem[ngItem.id] = writeSample(report.measurements.samplesByItem[ngItem.id], 4, 79, ngValue);
  expected[1][4][79] = ngValue;
  assert.deepEqual(reportCompletionIssues(report), []);
  const missing = structuredClone(report);
  missing.measurements.samplesByItem[ngItem.id] = writeSample(missing.measurements.samplesByItem[ngItem.id], 4, 79, '');
  assert.ok(reportCompletionIssues(missing).some((issue) => /漏填 1 格/.test(issue)));
  const saved = await saveReport(jsonRequest('/api/reports', 'PATCH', { id: report.id, version: report.version, measurements: report.measurements }));
  assert.equal(saved.status, 200, await saved.text());
  report = (await readReport(report.id))!;
  const measured = getReportRevision(report);
  assert.equal(getReportSampleRows(measured), 80);
  for (const [index, item] of measured.items.entries()) for (const c of BATCH_COLUMNS) for (let r = 0; r < 80; r++) {
    assert.equal(readSample(item.samples, c, r), expected[index][c][r]);
  }
  assert.equal(computeBatchMeasurementStats(measured, preset)[4].ngQty, 1);
  const cleared = clearRevisionMeasurements(measured, 2);
  for (const item of cleared.items.slice(1)) for (let r = 0; r < 80; r++) {
    assert.equal(readSample(item.samples, 2, r), '');
    assert.equal(readSample(item.samples, 4, r), readSample(measured.items.find((entry) => entry.id === item.id)!.samples, 4, r));
  }
  const output = path.resolve('.tmp/cavity80-verification');
  await mkdir(output, { recursive: true });
  await writeFile(path.join(output, 'preview.json'), JSON.stringify(preview, null, 2));
  await writeFile(path.join(output, 'ui-fixture.json'), JSON.stringify({
    db: { ...db, parts: db.parts.filter((entry) => entry.id === part.id) }, report,
  }));
  const payload = { part, rev: measured, preset, tools: report.snapshot.tools,
    moldNo: report.snapshot.moldNo, moldCave: report.snapshot.moldCave, reportKey: '_TEST80' };
  const buffers: Record<string, Buffer> = {};
  for (const format of ['docx', 'xlsx']) {
    const exported = await exportReport(jsonRequest('/api/export/' + format, 'POST', payload), { params: Promise.resolve({ format }) });
    assert.equal(exported.status, 200);
    buffers[format] = Buffer.from(await exported.arrayBuffer());
    await writeFile(path.join(output, '7004A0580-80-test.' + format), buffers[format]);
  }
  const zip = await JSZip.loadAsync(buffers.docx);
  const xml = await zip.file('word/document.xml')!.async('string');
  const wordCells = read007cMeasurements(xml);
  assert.equal(wordCells.length, 13 * 5 * 80);
  for (const cell of wordCells) {
    assert.equal(cell.text, expected[cell.no - 1][cell.column][cell.sample - 1], `Word item ${cell.no}, case ${cell.column + 1}, cavity ${cell.sample}`);
    if (cell.no === 2 && cell.column === 4 && cell.sample === 80) assert.ok(cell.xml.includes('CC0000'));
  }
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffers.xlsx as any);
  const sheet = workbook.worksheets[1];
  let header = 0;
  sheet.eachRow((row) => { if (row.getCell(1).text === 'No.' && row.getCell(2).text.includes('Specification')) header = row.number; });
  assert.ok(header > 0);
  assert.equal(sheet.rowCount - header, 13 * 80);
  for (let i = 0; i < 13; i++) for (const c of BATCH_COLUMNS) for (let r = 0; r < 80; r++) {
    assert.equal(sheet.getCell(header + 1 + i * 80 + r, 4 + c).text, expected[i][c][r], `Excel item ${i + 1}, case ${c + 1}, cavity ${r + 1}`);
  }
  assert.equal(sheet.getCell(header + 1 + 80 + 79, 8).font.color?.argb, 'FFCC0000');
  assert.equal(hash(await readFile(source)), hash(original), 'Source Word must stay unchanged');
  const reportResult = { standardItems: 13, sourceBlocks: 37, moldCave: 80, columns: 5,
    verifiedMeasurementCells: 13 * 5 * 80, wordSampleGroups: 20, excelMeasurementRows: 13 * 80,
    savedAndReloaded: true, legacyIndexCompatibility: true, ngAt80RedInBothExports: true,
    sourceUnchanged: true, conflictsRejected: true, output };
  await writeFile(path.join(output, 'result.json'), JSON.stringify(reportResult, null, 2));
  console.log(JSON.stringify(reportResult));
}
main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
