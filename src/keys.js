// The hunting key: made here, encrypted with a password, never sent anywhere.
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { generatePrivateKey, privateKeyToAccount } from './vendor/viem.js';

export const HOME = process.env.ZENYX_HOME || join(homedir(), '.zenyx');
const KEY = join(HOME, 'key.json'), CONFIG = join(HOME, 'config.json'), SCRYPT = { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };
const save = (f, v) => { mkdirSync(HOME, { recursive: true, mode: 0o700 }); writeFileSync(f, JSON.stringify(v, null, 2) + '\n', { mode: 0o600 }); };
export const readConfig = () => (existsSync(CONFIG) ? JSON.parse(readFileSync(CONFIG, 'utf8')) : {});
export const writeConfig = (c) => save(CONFIG, { ...readConfig(), ...c });
export const keyAddress = () => (existsSync(KEY) ? JSON.parse(readFileSync(KEY, 'utf8')).address : null);

export function newKey(password) {
  if (existsSync(KEY)) throw new Error(`There already is a key in ${KEY}. Move it away first if you want another one.`);
  if (password.length < 8) throw new Error('Use a password with at least 8 characters.');
  const key = generatePrivateKey(), { address } = privateKeyToAccount(key), salt = randomBytes(16), iv = randomBytes(12), c = createCipheriv('aes-256-gcm', scryptSync(password, salt, 32, SCRYPT), iv);
  const data = Buffer.concat([c.update(key, 'utf8'), c.final()]); save(KEY, { address, salt: salt.toString('hex'), iv: iv.toString('hex'), tag: c.getAuthTag().toString('hex'), data: data.toString('hex') }); return address;
}
export function openKey(password) {
  if (process.env.ZENYX_KEY) return privateKeyToAccount(process.env.ZENYX_KEY.startsWith('0x') ? process.env.ZENYX_KEY : `0x${process.env.ZENYX_KEY}`);
  if (!existsSync(KEY)) throw new Error('There is no hunting key yet. Make one with: zenyx key');
  const j = JSON.parse(readFileSync(KEY, 'utf8')), b = (k) => Buffer.from(j[k], 'hex'), d = createDecipheriv('aes-256-gcm', scryptSync(password, b('salt'), 32, SCRYPT), b('iv')); d.setAuthTag(b('tag'));
  try { return privateKeyToAccount(Buffer.concat([d.update(b('data')), d.final()]).toString('utf8')); } catch { throw new Error('That password does not open the key.'); }
}
