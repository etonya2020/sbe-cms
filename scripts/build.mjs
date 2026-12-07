// Joins the files in /source into one static page: public/index.html
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const files = readdirSync(join(root, 'source')).filter((f) => /^\d+-/.test(f)).sort();
const parts = files.map((f) => readFileSync(join(root, 'source', f), 'utf8'));

const scalc = readFileSync(join(root, 'src', 'scalc.js'), 'utf8').replace(/^export /gm, '');
const fcalc = readFileSync(join(root, 'src', 'fcalc.js'), 'utf8').replace(/^export /gm, '');
const dcalc = readFileSync(join(root, 'src', 'dcalc.js'), 'utf8').replace(/^export /gm, '');
const ascalc = readFileSync(join(root, 'src', 'ascalc.js'), 'utf8').replace(/^export /gm, '');
const wsched = readFileSync(join(root, 'src', 'wsched.js'), 'utf8').replace(/^export /gm, '');
const acalc = readFileSync(join(root, 'src', 'acalc.js'), 'utf8').replace(/^export /gm, '');
const chsrc = readFileSync(join(root, 'src', 'chcalc.js'), 'utf8'), chnames = [...chsrc.matchAll(/^export (?:const|function) (\w+)/gm)].map((m) => m[1]);
const chcalc = 'var CHC=(function(){' + chsrc.replace(/^export /gm, '') + '\nreturn {' + chnames.map((n) => n + ':' + n).join(',') + '};})();';
const flsrc = readFileSync(join(root, 'src', 'flcalc.js'), 'utf8'), flnames = [...flsrc.matchAll(/^export (?:const|function) (\w+)/gm)].map((m) => m[1]);
const flcalc = 'var FLC=(function(){' + flsrc.replace(/^export /gm, '') + '\nreturn {' + flnames.map((n) => n + ':' + n).join(',') + '};})();';
const mksrc = readFileSync(join(root, 'src', 'mkcalc.js'), 'utf8'), mknames = [...mksrc.matchAll(/^export (?:const|function) (\w+)/gm)].map((m) => m[1]);
const mkcalc = 'var MKC=(function(){' + mksrc.replace(/^export /gm, '') + '\nreturn {' + mknames.map((n) => n + ':' + n).join(',') + '};})();';
let html = parts.join('').replaceAll('@@VER@@', pkg.version).replace('/*@@SCALC@@*/', () => scalc).replace('/*@@FCALC@@*/', () => fcalc).replace('/*@@DCALC@@*/', () => dcalc).replace('/*@@ACALC@@*/', () => acalc).replace('/*@@CHCALC@@*/', () => chcalc).replace('/*@@MKCALC@@*/', () => mkcalc).replace('/*@@FLCALC@@*/', () => flcalc).replace('/*@@ASCALC@@*/', () => ascalc).replace('/*@@WSCHED@@*/', () => wsched);
if (!html.includes('<div id="login"')) throw new Error('source/00-head.html is missing the sign-in container');
html = html.replace('<div id="login"', '</head><body>\n<div id="login"');

const out =
  '<!doctype html>\n<html lang="en"><head><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">' +
  '<meta name="theme-color" content="#0B2A5B"><link rel="icon" href="/platform/dev-icon-32.png" type="image/png"><link rel="apple-touch-icon" href="/platform/dev-icon-180.png"><link rel="manifest" href="/api/manifest">' +
  '<script>(function(){var m=location.pathname.split(\'/\');if(m[1]===\'c\'&&m[2]){var l=document.querySelector(\'link[rel=manifest]\');if(l)l.href=\'/api/manifest?c=\'+m[2]}window.addEventListener(\'load\',function(){try{if(navigator.serviceWorker)navigator.serviceWorker.register(\'/sw.js\').catch(function(){})}catch(e){}})})()</script>' +
  '<meta name="app-version" content="' + pkg.version + '"><style>html,body{margin:0}</style>\n' +
  html + '\n</body></html>\n';
writeFileSync(join(root, 'public', 'index.html'), out);
/* keep the owner panel's version label in step */
const pp = join(root, 'public', 'platform', 'index.html');
writeFileSync(pp, readFileSync(pp, 'utf8').replace(/(<i id="ver"[^>]*>)V[\d.]+/, '$1V' + pkg.version));
console.log('Built public/index.html v' + pkg.version + ' (' + Math.round(out.length / 1024) + ' KB) from ' + files.length + ' source files');
