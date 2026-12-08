import crypto from 'node:crypto';
import {promisify} from 'node:util';
const scrypt = promisify(crypto.scrypt), COST = 16384;
/** scrypt$N$salt$key — salted, slow to brute force, never reversible. */
export async function hashPassword(password) {
  const salt = crypto.randomBytes(16), key = await scrypt(String(password), salt, 64, {N:COST, r:8, p:1});
  return `scrypt$${COST}$${salt.toString('base64url')}$${key.toString('base64url')}`;
}
export async function verifyPassword(password, stored) {
  try {
    const [alg, n, salt, key] = String(stored || '').split('$');
    if (alg !== 'scrypt' || !salt || !key || !(Number(n) >= 1024 && Number(n) <= 1048576)) return false;
    const expected = Buffer.from(key, 'base64url'), actual = await scrypt(String(password), Buffer.from(salt, 'base64url'), expected.length, {N:Number(n), r:8, p:1, maxmem:256 * 1048576});
    return crypto.timingSafeEqual(actual, expected);
  } catch { return false; }
}
/** Used for unknown usernames so a miss takes as long as a wrong password. */
export const dummyHash = await hashPassword(crypto.randomBytes(16).toString('hex'));
export const usernameProblem = u => /^[a-z0-9][a-z0-9._@-]{2,79}$/.test(u) ? '' : 'Username must be 3–80 characters: letters, numbers, dot, dash, underscore or @';
export const passwordProblem = p => typeof p !== 'string' || p.length < 12 ? 'Password must be at least 12 characters' : p.length > 200 ? 'Password must be at most 200 characters' : /^(.)\1+$/.test(p) ? 'Choose a less predictable password' : '';
