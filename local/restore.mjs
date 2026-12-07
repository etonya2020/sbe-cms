// Puts a backup file into this computer's copy of the system. Usage: node local/restore.mjs <backup-file.json>
// The sync agent then sends the restored records to the cloud on its next round.
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeD1 } from './sqlite-d1.mjs';
import { restoreFile } from './sync-agent.mjs';
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), file = process.argv[2];
if (!file) { console.log('Usage: node local/restore.mjs <backup-file.json>'); process.exit(1); }
const db = makeD1(join(process.env.DATA_DIR || join(root, 'local-data'), 'attendance.sqlite')), env = { DB: db };
const j = JSON.parse((await import('node:fs')).readFileSync(file, 'utf8'));
console.log('Restored ' + await restoreFile(env, j.slug, file) + ' records for ' + j.slug + '.');
