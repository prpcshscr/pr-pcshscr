#!/usr/bin/env node
/** Node test runner: evaluates src/*.gs + mocks + tests in one VM context (like Apps Script's shared global scope). */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const FIRST = ['Config.gs', 'Utils.gs', 'ErrorHandler.gs']; // mirrors filePushOrder in .clasp.json
const gsFiles = FIRST.concat(fs.readdirSync(path.join(ROOT, 'src')).filter((f) => f.endsWith('.gs') && FIRST.indexOf(f) < 0).sort());
const gsSource = gsFiles.map((f) => `// ---- ${f}\n` + fs.readFileSync(path.join(ROOT, 'src', f), 'utf8')).join('\n');

const ctx = vm.createContext({ console, crypto: globalThis.crypto || require('crypto').webcrypto, atob, btoa });
ctx.__GAS_SOURCE__ = gsSource;
const run = (file, code) => vm.runInContext(code, ctx, { filename: file });
run('gas-mocks.js', fs.readFileSync(path.join(__dirname, 'helpers', 'gas-mocks.js'), 'utf8'));
run('src-bundle.gs', gsSource);
run('harness.js', fs.readFileSync(path.join(__dirname, 'helpers', 'harness.js'), 'utf8'));
ctx.installGasMocks(ctx);
for (const f of fs.readdirSync(path.join(__dirname, 'unit')).filter((x) => x.endsWith('.test.js')).sort()) {
  run(f, fs.readFileSync(path.join(__dirname, 'unit', f), 'utf8'));
}
const results = ctx.runAll(process.argv[2]);
let failed = 0;
for (const r of results) {
  if (r.ok) console.log(`  ok   ${r.name} (${r.ms}ms)`);
  else { failed++; console.log(`  FAIL ${r.name}\n       ${r.error.replace(/\n/g, '\n       ')}`); }
}
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
