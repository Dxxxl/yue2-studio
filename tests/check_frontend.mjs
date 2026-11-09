// Run with: node --experimental-vm-modules tests/check_frontend.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { SourceTextModule } from "node:vm";

const root = new URL("../yue2_studio/static/", import.meta.url);
const names = ["lyrics.js", "notebook.js", "listening.js", "ui.js", "api.js", "app.js", "views/create.js", "views/song.js", "views/project.js"];
for (const name of names) new SourceTextModule(await readFile(new URL(name, root), "utf8"));
const module = new SourceTextModule(await readFile(new URL("lyrics.js", root), "utf8"));
await module.link(() => { throw new Error("Pure lyric helper must not import dependencies"); });
await module.evaluate();
const add = module.namespace.addChorusBreaks;
const input = "[Verse]\n甲\n\n[Chorus]\n乙\n\n[Verse]\n丙\n\n[Chorus]\n丁\n\n[Interlude]\n\n[Outro]\n戊";
const result = add(input);
assert.equal(result.count, 1);
assert.equal(add(result.text).count, 0, "Repeated clicks must not insert duplicate breaks");
assert.ok(result.text.includes("乙\n\n[Interlude]\n\n[Verse]"));
assert.equal(add("[chorus]\n甲\n\n[instrumental]\n\n[verse]\n乙").count, 0);
assert.equal(add("[Chorus 2]\n甲").count, 1);
assert.equal(add("[Verse]\n甲").text, "[Verse]\n甲");
console.log("9 frontend modules parsed; 6 lyric transformation assertions passed");
