const fs = require('node:fs');
const https = require('node:https');
const next = require('next');
const { createAccessGuard, loginRequired } = require('./scripts/fai-access.cjs');

const hostname = process.env.KST_FAI_BIND_HOST || '0.0.0.0';
const port = Number(process.env.PORT || 3080);
const pfxPath = process.env.KST_FAI_HTTPS_PFX;
const pfxPassword = process.env.KST_FAI_HTTPS_PFX_PASSWORD || '';

if (!pfxPath || !fs.existsSync(pfxPath)) {
  console.error('HTTPS certificate file was not found. Run the HTTPS setup script first.');
  process.exit(1);
}

const app = next({ dev: false, hostname, port });
const handle = app.getRequestHandler();
const requireLogin = loginRequired(__dirname);
const checkAccess = createAccessGuard(requireLogin);

app.prepare().then(() => {
  const server = https.createServer(
    { pfx: fs.readFileSync(pfxPath), passphrase: pfxPassword },
    async (req, res) => {
      try {
        res.setHeader('X-FAI-Access-Mode', requireLogin ? 'login' : 'trial');
        if (checkAccess(req, res)) await handle(req, res);
      } catch (error) {
        console.error('FAI request failed:', error.message);
        if (!res.headersSent) res.statusCode = 500;
        if (!res.writableEnded) res.end();
      }
    },
  );

  server.listen(port, hostname, () => {
    console.log(`KST FAI HTTPS server listening on https://${hostname}:${port}`);
  });
}).catch((error) => {
  console.error('FAI startup failed:', error.message);
  process.exitCode = 1;
});
