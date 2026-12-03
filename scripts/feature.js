import { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';

const [email, status] = process.argv.slice(2);
if (!email || !['on', 'off'].includes(status)) {
  console.error('Usage: node feature.js <account-email> <on|off>');
  process.exit(2);
}

const db = new DatabaseSync(resolve(process.env.DATA_DIR || 'data', 'directory.sqlite'));
const result = db.prepare('UPDATE users SET featured = ? WHERE email = ?').run(
  Number(status === 'on'), email.trim().toLowerCase()
);
db.close();

if (!result.changes) {
  console.error('Account not found.');
  process.exitCode = 1;
} else {
  console.log('Buildemics Researcher badge ' + (status === 'on' ? 'enabled.' : 'disabled.'));
}

