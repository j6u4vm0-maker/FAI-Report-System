const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

function verify(root) {
  root = path.resolve(root);
  const rootManifest = path.join(root, 'package.json');
  const manifest = readJson(rootManifest);
  const lock = readJson(path.join(root, 'package-lock.json'));
  const modules = path.join(root, 'node_modules') + path.sep;
  assert.equal(lock.packages[''].version, manifest.version, 'Package manifest and lockfile versions differ');

  for (const [entry, info] of Object.entries(lock.packages)) {
    if (!entry.startsWith('node_modules/')) continue;
    const file = path.join(root, entry, 'package.json');
    if (info.optional && !fs.existsSync(file)) continue;
    assert.equal(readJson(file).version, info.version, `Installed version differs from lockfile: ${entry}`);
  }

  function resolvePackage(from, name) {
    const resolver = createRequire(from);
    let resolved;
    try { resolved = resolver.resolve(name + '/package.json'); }
    catch {
      let dir = path.dirname(resolver.resolve(name));
      while (dir.startsWith(modules)) {
        const file = path.join(dir, 'package.json');
        if (fs.existsSync(file) && readJson(file).name === name) {
          resolved = file;
          break;
        }
        dir = path.dirname(dir);
      }
    }
    assert.ok(resolved?.startsWith(modules), `Package not found in bundle: ${name}`);
    return resolved;
  }

  const next = resolvePackage(rootManifest, 'next');
  const excel = resolvePackage(rootManifest, 'exceljs');
  const prisma = resolvePackage(rootManifest, 'prisma');
  const prismaConfig = resolvePackage(prisma, '@prisma/config');
  const expected = [
    [next, 'postcss', manifest.overrides?.postcss],
    [excel, 'uuid', manifest.overrides?.exceljs?.uuid],
    [prismaConfig, 'deepmerge-ts', manifest.overrides?.['@prisma/config']?.['deepmerge-ts']],
    [prismaConfig, 'effect', manifest.overrides?.['@prisma/config']?.effect],
  ];
  for (const [parent, name, version] of expected) {
    assert.ok(/^\d+\.\d+\.\d+$/.test(version), `Missing locked security override: ${name}`);
    assert.equal(readJson(resolvePackage(parent, name)).version, version, `Incorrect version resolved for ${name}`);
  }
  assert.equal(process.platform + ':' + process.arch, 'win32:x64', 'The offline bundle requires Windows x64 Node.js');
  const swc = resolvePackage(next, '@next/swc-win32-x64-msvc');
  assert.equal(readJson(swc).version, readJson(next).version, 'Next.js native compiler version differs');
  assert.ok(fs.statSync(path.join(modules, '.prisma', 'client', 'query_engine-windows.dll.node')).size > 0);
  return Object.fromEntries(expected.map(([, name, version]) => [name, version]));
}

module.exports = { verify };
if (require.main === module) {
  try { console.log(JSON.stringify(verify(process.argv[2] || process.cwd()))); }
  catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
