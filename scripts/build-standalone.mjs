// Builds dist/sbe-standalone.html: one file, no server, data kept in the browser. For testing only.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
let html = readFileSync(join(root, 'public', 'index.html'), 'utf8');
let shim = readFileSync(join(root, 'local', 'shim-local.js'), 'utf8');
const logic = readFileSync(join(root, 'src', 'kiosk-logic.js'), 'utf8').replace(/^export /gm, '');
shim = shim.replace('/*__KIOSK_LOGIC__*/', () => logic);
const tag = '<script src="/shim.js"></script>';
if (!html.includes(tag)) throw new Error('shim tag not found: build public/index.html first');
html = html.replace(tag, () => '<script>' + shim + '</script>').replace('<link rel="icon" href="/favicon.svg" type="image/svg+xml">', '');
html = html.replace('<script>\n(function', '<script>\n(function');
mkdirSync(join(root, 'dist'), { recursive: true });
writeFileSync(join(root, 'dist', 'sbe-standalone.html'), html);
console.log('Built dist/sbe-standalone.html v' + pkg.version + ' (' + Math.round(html.length / 1024) + ' KB)');
