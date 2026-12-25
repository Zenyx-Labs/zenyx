// Collects the few viem functions Zenyx uses into one readable file, so an install writes 40 files and not thousands.
// Run it after changing the viem version: npm run vendor
import { spawnSync } from 'node:child_process'; import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'; import { join } from 'node:path'; import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url)), tmp = mkdtempSync(join(root, 'node_modules', '.vendor-')), entry = join(tmp, 'in.mjs'), out = join(tmp, 'out.mjs');
try {
  writeFileSync(entry, `export { decodeAbiParameters, decodeErrorResult, decodeEventLog, decodeFunctionResult, encodeDeployData, encodeFunctionData, getContractAddress, keccak256, parseAbi, toHex } from 'viem';\nexport { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';\n`);
  const r = spawnSync(process.execPath, [join(root, 'web/node_modules/rolldown/bin/cli.mjs'), entry, '--file', out, '--format', 'esm', '--platform', 'node', '--sourcemap'], { cwd: root, encoding: 'utf8' }); if (r.status) throw new Error(r.stderr || r.stdout);
  const code = readFileSync(out, 'utf8'), used = [...new Set(JSON.parse(readFileSync(out + '.map', 'utf8')).sources.map((p) => p.replaceAll('\\', '/').replace('.vendor-', '')).map((p) => /^(?:(?:\.\.?|node_modules)\/)*((?:@[^/]+\/)?[^/]+)\//.exec(p)?.[1]).filter((n) => n && existsSync(join(root, 'node_modules', n, 'package.json'))))].sort(); if (!used.includes('viem')) throw new Error('Could not see which packages were used.');
  const about = used.map((n) => { const d = join(root, 'node_modules', n), p = JSON.parse(readFileSync(join(d, 'package.json'), 'utf8')), f = ['LICENSE', 'LICENSE.md', 'license'].map((x) => join(d, x)).find(existsSync); return { n, v: p.version, l: p.license, text: f ? readFileSync(f, 'utf8') : `${p.license}, ${JSON.stringify(p.author || p.repository)}` }; });
  const dir = join(root, 'src/vendor'); mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'viem.js'), `// Made by tools/vendor.mjs from ${about.map((a) => `${a.n} ${a.v}`).join(', ')}. Do not edit. Licences: LICENSES.txt\n${code.replace(/^\/\/# sourceMappingURL=.*$/m, '')}`);
  writeFileSync(join(dir, 'LICENSES.txt'), about.map((a) => `==== ${a.n} ${a.v} (${a.l})\n\n${a.text.trim()}\n`).join('\n')); console.log(about.map((a) => `${a.n} ${a.v} ${a.l}`).join('\n'), '\n', code.length, 'bytes');
} finally { rmSync(tmp, { recursive: true, force: true }); }
