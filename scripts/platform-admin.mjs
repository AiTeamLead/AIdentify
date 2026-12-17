#!/usr/bin/env node
// PLT-1: create (or reset the password of, or deactivate) a Platform Super Admin. Run by whoever holds the OWNER database login,
// never over HTTP, so no request can create the first platform admin.
//   npm run platform:admin -- --email you@company.com [--name "Your Name"]      password from PLATFORM_ADMIN_PASSWORD, else a random one is printed once
//   npm run platform:admin -- --email you@company.com --deactivate              revokes access at their next request
// Uses DATABASE_ADMIN_URL (else DATABASE_URL) from the environment / .env. Passwords follow the staff rule (12+ characters, not common).
import crypto from 'node:crypto';
import { connect, sqlStore, adminUrl } from '../lib/db.js';
import { weakPassword, hashPassword } from '../lib/backend.js';
import { isEmail } from '../lib/text.js';

const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : ''; };

async function main() {
  const email = opt('email').trim().toLowerCase(), name = opt('name') || 'Platform admin';
  if (!isEmail(email)) { console.error('Give --email you@company.com'); process.exit(2); }
  const url = adminUrl();
  if (!url) { console.error('No database: set DATABASE_ADMIN_URL (the owner login) in the environment or .env. The Platform Super Admin needs PostgreSQL.'); process.exit(2); }
  const c = await connect(url, { retries: 1 });
  try {
    await sqlStore(c.q, { driver: c.driver, close: c.close, tx: c.tx }).init(); // applies pending migrations as the owner; the app login cannot
    const S = process.env.DATABASE_SCHEMA ? '"' + process.env.DATABASE_SCHEMA + '".' : '';
    if (args.includes('--deactivate')) {
      const n = (await c.q(`update ${S}aaas_platform_admins set active = false where email = $1 returning email`, [email])).length;
      if (n) await c.q(`insert into ${S}aaas_admin_audit (actor, action, target_email) values ('cli:owner', 'platform_admin_deactivated', $1)`, [email]);
      console.log(n ? `${email} is deactivated.` : `${email} is not a platform admin.`);
      return;
    }
    const given = (process.env.PLATFORM_ADMIN_PASSWORD || '').trim(), pw = given || crypto.randomBytes(18).toString('base64url');
    const weak = weakPassword(pw); if (weak) { console.error('PLATFORM_ADMIN_PASSWORD: ' + weak); process.exit(2); }
    await c.q(`insert into ${S}aaas_platform_admins (email, name, hash, created_by) values ($1, $2, $3, 'cli:owner')
      on conflict (email) do update set hash = excluded.hash, name = excluded.name, active = true`, [email, name, hashPassword(pw)]);
    await c.q(`insert into ${S}aaas_admin_audit (actor, action, target_email) values ('cli:owner', 'platform_admin_set', $1)`, [email]);
    console.log(`Platform admin ready: ${email}` + (given ? '' : `\nPassword (shown once): ${pw}`));
  } finally { await c.close().catch(() => {}); }
}
main().catch((e) => { console.error(e.message); process.exit(1); });
