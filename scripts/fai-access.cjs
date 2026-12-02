const { randomBytes, timingSafeEqual } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const accessFile = process.env.KST_FAI_ACCESS_FILE
  || path.join(process.env.LOCALAPPDATA || '', 'KST', 'FAI', 'https', 'fai-accounts.json');

function loginRequired(root = process.cwd()) {
  return fs.existsSync(path.join(root, 'fai-require-login.flag'));
}

function readAccounts() {
  const accounts = JSON.parse(fs.readFileSync(accessFile, 'utf8'));
  if (!Array.isArray(accounts) || !accounts.some((account) => account?.role === 'admin')
      || accounts.some((account) => !/^[A-Za-z0-9_.-]{1,40}$/.test(account?.username ?? '')
        || !['admin', 'operator'].includes(account.role) || typeof account.password !== 'string' || account.password.length < 16)
      || new Set(accounts.map((account) => account.username)).size !== accounts.length) {
    throw new Error('FAI account configuration is invalid.');
  }
  return accounts;
}

function setupAccounts() {
  if (!process.env.LOCALAPPDATA && !process.env.KST_FAI_ACCESS_FILE) throw new Error('LOCALAPPDATA is required.');
  fs.mkdirSync(path.dirname(accessFile), { recursive: true });
  const accounts = [
    { username: 'admin', role: 'admin', password: randomBytes(18).toString('base64url') },
    { username: 'fai', role: 'operator', password: randomBytes(18).toString('base64url') },
  ];
  try {
    fs.writeFileSync(accessFile, JSON.stringify(accounts, null, 2), { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
  readAccounts();
  console.log(accessFile);
}

function acceptsRequestOrigin(request, response) {
  if (request.method === 'GET' || request.method === 'HEAD') return true;
  const origin = request.headers.origin;
  if (request.headers['sec-fetch-site'] === 'cross-site' || (origin && origin !== 'https://' + request.headers.host)) {
    response.writeHead(403).end();
    return false;
  }
  return true;
}

function createAccessGuard(requireLogin) {
  if (!requireLogin) return acceptsRequestOrigin;
  const accounts = readAccounts();
  const keys = accounts.map((account) => ({
    username: account.username,
    role: account.role,
    credential: Buffer.from(account.username + ':' + account.password),
  }));
  const auditPath = path.join(path.dirname(accessFile), 'fai-actions.jsonl');
  const failures = new Map();
  const writeRoutes = new Set(['/api/reports', '/api/reports/state', '/api/reports/name', '/api/reports/copy', '/api/export/docx', '/api/export/xlsx', '/api/export/pdf']);
  const auditRoutes = new Set(['/api/db', '/api/revisions', '/api/reports', '/api/reports/state', '/api/reports/name', '/api/reports/copy', '/api/upload-drawing', '/api/fai-word/import', '/api/fai-word/export']);

  return function checkAccess(request, response) {
    const remote = request.socket.remoteAddress;
    const now = Date.now();
    const attempt = failures.get(remote);
    const activeAttempt = attempt?.expires > now ? attempt : undefined;
    if (activeAttempt?.count >= 12) {
      response.writeHead(429, { 'Retry-After': 60 }).end('請稍後再試。');
      return false;
    }
    const header = request.headers.authorization ?? '';
    const match = /^Basic ([A-Za-z0-9+/=]{1,512})$/i.exec(header);
    const supplied = match ? Buffer.from(match[1], 'base64') : Buffer.alloc(0);
    const account = keys.find(({ credential }) => credential.length === supplied.length && timingSafeEqual(credential, supplied));
    if (!account) {
      if (header) {
        if (failures.size >= 2048) for (const [key, entry] of failures) {
          if (entry.expires <= now || failures.size >= 2048) failures.delete(key);
        }
        failures.set(remote, { expires: activeAttempt?.expires ?? now + 60_000, count: (activeAttempt?.count ?? 0) + 1 });
      }
      response.writeHead(401, { 'WWW-Authenticate': 'Basic realm="KST FAI", charset="UTF-8"', 'Cache-Control': 'no-store' }).end();
      return false;
    }
    failures.delete(remote);
    const method = request.method;
    const url = new URL(request.url, 'https://localhost');
    if (method !== 'GET' && method !== 'HEAD') {
      if (!acceptsRequestOrigin(request, response)) return false;
      if (account.role !== 'admin' && !writeRoutes.has(url.pathname)) {
        response.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' })
          .end(JSON.stringify({ error: '請使用管理者帳號修改圖面檢驗標準。' }));
        return false;
      }
      if (auditRoutes.has(url.pathname)) response.once('finish', () => {
        if (response.statusCode >= 400) return;
        const line = JSON.stringify({ time: new Date().toISOString(), account: account.username, method, route: url.pathname, status: response.statusCode });
        fs.appendFile(auditPath, line + '\n', (error) => { if (error) console.error('FAI action log failed:', error.message); });
      });
    }
    response.setHeader('X-FAI-Role', account.role);
    return true;
  };
}

module.exports = { loginRequired, readAccounts, createAccessGuard };
if (require.main === module && loginRequired(process.argv[2])) setupAccounts();
