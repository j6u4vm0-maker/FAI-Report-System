const fs = require('node:fs');
const https = require('node:https');
const path = require('node:path');
const { createRequire } = require('node:module');
const { X509Certificate } = require('node:crypto');
const assert = require('node:assert/strict');
const { loginRequired, readAccounts } = require('./fai-access.cjs');

const [mode, root, backup, address, certificate, runtimeRoot] = process.argv.slice(2);
const fromTarget = createRequire(path.join(runtimeRoot || root, 'package.json'));
const { PrismaClient } = fromTarget('@prisma/client');
const open = (file) => new PrismaClient({ datasourceUrl: 'file:' + file.replaceAll('\\', '/') });

async function readDatabase(db) {
  assert.deepEqual(await db.$queryRaw`PRAGMA integrity_check`, [{ integrity_check: 'ok' }]);
  const revisions = await db.$queryRaw`SELECT id, drawingUrl, batchesJson FROM Revision`;
  const hasReports = await db.$queryRaw`SELECT name FROM sqlite_schema WHERE name = 'FaiReport'`;
  const reports = hasReports.length
    ? await db.$queryRaw`SELECT * FROM FaiReport`
    : [];
  const hasMarker = await db.$queryRaw`SELECT name FROM sqlite_schema WHERE name = 'FaiReportMigration'`;
  const migrated = hasMarker.length && (await db.$queryRaw`SELECT id FROM FaiReportMigration WHERE id = 1`).length;
  return { revisions, reports, migrated };
}

async function verify(base, db) {
  const summaries = await (await fetch(new URL('/api/reports', base))).json();
  assert.ok(Array.isArray(summaries), 'Report list unavailable');
  const known = new Set(summaries.map((r) => r.id));
  if (db.migrated) {
    for (const row of db.reports) {
      assert.ok(known.has(row.id), 'A saved report is missing');
      const response = await fetch(new URL('/api/reports?id=' + encodeURIComponent(row.id), base));
      assert.equal(response.status, 200);
      const report = await response.json();
      assert.deepEqual(report.snapshot, JSON.parse(row.snapshot));
      assert.deepEqual(report.measurements, JSON.parse(row.measurements));
      assert.equal(report.status, row.status ?? 'archived');
      assert.equal(report.version, row.version);
    }
    return db.reports.length;
  }
  for (const rev of db.revisions) {
    const id = 'legacy:' + rev.id;
    assert.ok(known.has(id), 'A legacy report is missing');
    const response = await fetch(new URL('/api/reports?id=' + encodeURIComponent(id), base));
    assert.equal(response.status, 200);
    const report = await response.json();
    const stored = JSON.parse(rev.batchesJson);
    const batches = Array.isArray(stored) ? stored : stored.batches || [];
    assert.deepEqual(report.measurements.batches, batches.map((b) => ({
      batchNo: b.batchNo || '', date: b.date ?? '',
      ...(Number.isInteger(b.sampleCount) && b.sampleCount >= 1 && b.sampleCount <= 80 ? { sampleCount: b.sampleCount } : {})
    })));
    assert.deepEqual(report.measurements.toolCodesByBatch, stored.toolCodesByBatch || {});
    assert.equal(report.snapshot.revision.drawingUrl, rev.drawingUrl);
    const items = await database.$queryRaw`SELECT id, samplesJson FROM DimensionItem WHERE revisionId = ${rev.id}`;
    for (const item of items) {
      const key = item.id.startsWith(rev.id + '_') ? item.id.slice(rev.id.length + 1) : item.id;
      assert.deepEqual(report.measurements.samplesByItem[key], JSON.parse(item.samplesJson));
    }
  }
  return db.revisions.length;
}

function httpsHealth() {
  assert.ok(address && certificate, 'HTTPS 健康檢查缺少網址或憑證路徑。');
  const ca = new X509Certificate(fs.readFileSync(certificate)).toString();
  const requireLogin = loginRequired(root);
  const headers = {};
  if (requireLogin) {
    const admin = readAccounts().find((account) => account.role === 'admin');
    headers.authorization = 'Basic ' + Buffer.from(admin.username + ':' + admin.password).toString('base64');
  }
  return new Promise((resolve, reject) => {
    https.get(new URL('/api/db', address), { ca, timeout: 10000, headers }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (part) => { body += part; });
      res.on('end', () => {
        try {
          assert.equal(res.statusCode, 200);
          assert.equal(res.headers['x-fai-access-mode'], requireLogin ? 'login' : 'trial', 'FAI 服務的登入模式與目前設定不同。');
          const standard = JSON.parse(body);
          assert.ok(Array.isArray(standard.parts) && Number.isInteger(standard.writeVersion));
          resolve();
        } catch (error) {
          reject(error);
        }
      });
    }).on('error', reject).on('timeout', function () { this.destroy(new Error('HTTPS check timed out')); });
  });
}

let database;
async function main() {
  if (mode === 'preflight') {
    require('./verify-offline-dependencies.cjs').verify(root);
    database = open(backup);
    assert.deepEqual(await database.$queryRaw`PRAGMA integrity_check`, [{ integrity_check: 'ok' }]);
    console.log('Offline Windows dependencies and SQLite engine verified.');
    return;
  }
  if (mode === 'https') {
    await httpsHealth();
    return;
  }
  if (mode === 'backup') {
    const source = open(path.join(root, 'prisma', 'dev.db'));
    try { await source.$executeRaw`VACUUM INTO ${backup}`; }
    finally { await source.$disconnect(); }
  }
  database = open(backup);
  const contents = await readDatabase(database);
  if (mode === 'verify') console.log('Reports verified: ' + await verify(address, contents));
  else if (mode === 'backup') console.log('SQLite backup is readable. Drawing revisions: ' + contents.revisions.length);
  else throw new Error('Unknown update check mode.');
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; }).finally(() => database?.$disconnect());
