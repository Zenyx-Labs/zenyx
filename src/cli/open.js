import { spawn } from 'node:child_process';
/** Opens an address we made ourselves in the default browser. */
export function openUrl(url) { if (process.env.ZENYX_NO_OPEN || !/^http:\/\/127\.0\.0\.1:\d+\/#k=[\w-]+$/.test(url)) return; const [c, a] = process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]]; try { const p = spawn(c, a, { stdio: 'ignore', detached: true }); p.on('error', () => {}); p.unref(); } catch { /* the address is on the screen */ } }
