import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
const require = createRequire(import.meta.url);
const electron = require("electron");
const result = spawnSync(electron, ["-e", "const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync(':memory:');console.log(db.prepare('SELECT 42 AS n').get().n);db.close();"], {
  env:{...process.env,ELECTRON_RUN_AS_NODE:"1"}, encoding:"utf8", timeout:15000, windowsHide:true
});
assert.equal(result.error,undefined);
assert.equal(result.status,0,result.stderr);
assert.equal(result.stdout.trim(),"42");
console.log("Electron SQLite runtime smoke: PASS");
