// Small helpers shared by Chief's tools (lib/orchestrator.js and lib/tools/*). Moved here unchanged from orchestrator.js.
import crypto from 'node:crypto';

export const parse = (s, d) => { try { return JSON.parse(s) ?? d; } catch { return d; } };
export const uid = () => crypto.randomBytes(6).toString('hex');
export const clip = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
export async function getJ(st, k, d) { return parse((await st.get(k))?.v, d) ?? d; }
export async function putJ(st, k, v) { await st.put(k, v == null ? null : JSON.stringify(v), Date.now()); }

// One writer at a time per stored key: a model can ask for several tools in one turn and they run together
// (e.g. two "remember" calls); without this, the last write would drop the other's change.
const keyLocks = new Map();
export async function withKey(key, fn) {
  const prev = keyLocks.get(key) || Promise.resolve();
  let release; const mine = new Promise((r) => { release = r; });
  const chain = prev.then(() => mine);
  keyLocks.set(key, chain);
  await prev;
  try { return await fn(); }
  finally { release(); if (keyLocks.get(key) === chain) keyLocks.delete(key); }
}

// Settings → Approvals & safety can switch a kind of outbound action off for the whole server (APPROVAL_<KIND>=block).
export const approvalBlocked = (k) => (process.env['APPROVAL_' + k] || '').trim() === 'block';
