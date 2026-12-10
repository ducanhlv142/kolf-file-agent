import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
const require = createRequire(import.meta.url);
const electron = require("electron");
const script = "const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync(':memory:');db.exec(\"CREATE VIRTUAL TABLE docs USING fts5(body,tokenize='unicode61 remove_diacritics 2')\");db.prepare('INSERT INTO docs(body) VALUES(?)').run('Hồ sơ kỹ thuật AWOS');const basic=db.prepare('SELECT 42 AS n').get().n;const fts=db.prepare('SELECT count(*) AS n FROM docs WHERE docs MATCH ?').get('\"ho\" AND \"so\" AND \"ky\" AND \"thuat\"').n;console.log(JSON.stringify({basic,fts}));db.close();";
const result = spawnSync(electron, ["-e", script], {
  env:{...process.env,ELECTRON_RUN_AS_NODE:"1"}, encoding:"utf8", timeout:15000, windowsHide:true
});
assert.equal(result.error,undefined);
assert.equal(result.status,0,result.stderr);
assert.deepEqual(JSON.parse(result.stdout.trim()),{basic:42,fts:1});
console.log("Electron SQLite + FTS5 Vietnamese search smoke: PASS");
