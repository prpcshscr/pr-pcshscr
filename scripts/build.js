#!/usr/bin/env node
/**
 * build.js — produce the clasp deploy root (dist/):
 *   - copies src/*.gs and src/appsscript.json
 *   - inlines frontend/*.html includes:  <!-- @include path -->  (.css -> <style>, .js -> <script>)
 * No secrets are read or written. Fails on missing includes.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'src');
const FE = path.join(ROOT, 'frontend');
const DIST = path.join(ROOT, 'dist');

function rmDir(dir) { if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true }); }

function inline(html, baseDir) {
  return html.replace(/<!--\s*@include\s+([^\s]+)\s*-->/g, (m, rel) => {
    const file = path.join(baseDir, rel);
    if (!fs.existsSync(file)) throw new Error('Missing include: ' + rel);
    const body = fs.readFileSync(file, 'utf8');
    if (/<\/script/i.test(body) && rel.endsWith('.js')) throw new Error('Literal </script> in ' + rel);
    if (rel.endsWith('.css')) return '<style>\n' + body + '\n</style>';
    if (rel.endsWith('.js')) return '<script>\n' + body + '\n</script>';
    return body;
  });
}

function build() {
  rmDir(DIST);
  fs.mkdirSync(DIST, { recursive: true });
  let count = 0;
  for (const f of fs.readdirSync(SRC)) {
    if (f.endsWith('.gs') || f === 'appsscript.json') { fs.copyFileSync(path.join(SRC, f), path.join(DIST, f)); count++; }
  }
  for (const f of fs.readdirSync(FE)) {
    if (!f.endsWith('.html')) continue;
    const out = inline(fs.readFileSync(path.join(FE, f), 'utf8'), FE);
    fs.writeFileSync(path.join(DIST, f), out, 'utf8');
    count++;
  }
  console.log(`build: ${count} files -> dist/`);
}

if (require.main === module) {
  try { build(); } catch (e) { console.error('build failed: ' + e.message); process.exit(1); }
}
module.exports = { build, inline };
