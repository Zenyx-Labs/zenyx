// Runs the forge binary that npm downloaded, whatever the system.
import { spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const os = { win32: 'win32', linux: 'linux', darwin: 'darwin' }[process.platform], cpu = process.arch === 'arm64' ? 'arm64' : 'amd64';
const r = spawnSync(fileURLToPath(new URL(`../node_modules/@foundry-rs/forge-${os}-${cpu}/bin/forge${os === 'win32' ? '.exe' : ''}`, import.meta.url)), process.argv.slice(2), { stdio: 'inherit' }); if (r.error) console.error(r.error.message); process.exit(r.status ?? 1);
