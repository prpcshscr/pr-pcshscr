#!/usr/bin/env node
/**
 * validate.js — static checks before push:
 *   1. every .gs file parses (syntax)
 *   2. client-callable (non-underscore) functions are only api*, doGet, run*, trigger_* (attack surface review)
 *   3. no obvious secrets committed (API key patterns)
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = path.resolve(__dirname, '..', 'src');
const ALLOWED_PUBLIC = /^(api[A-Z]\w*|doGet|doPost|runSetup|runMigrations|runVerifyInstallation|runDiagnostics|trigger_\w+|AppError)$/;
let failed = false;

for (const f of fs.readdirSync(SRC).filter((x) => x.endsWith('.gs'))) {
  const code = fs.readFileSync(path.join(SRC, f), 'utf8');
  try { new vm.Script(code, { filename: f }); } catch (e) { console.error(`SYNTAX ${f}: ${e.message}`); failed = true; }
  const re = /^function\s+([A-Za-z_$][\w$]*)\s*\(/gm;
  let m;
  while ((m = re.exec(code))) {
    if (!m[1].endsWith('_') && !ALLOWED_PUBLIC.test(m[1])) { console.error(`PUBLIC ${f}: ${m[1]} is callable from the client — rename with trailing _`); failed = true; }
  }
  if (/AIza[0-9A-Za-z_-]{30,}|sk-[A-Za-z0-9]{20,}/.test(code)) { console.error(`SECRET? ${f}`); failed = true; }
}
console.log(failed ? 'validate: FAILED' : 'validate: OK');
process.exit(failed ? 1 : 0);
