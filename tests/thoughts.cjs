// Aux replies from reasoning models: <Thoughts> blocks with braces/JSON drafts, fail results, prose around JSON.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const src = fs.readFileSync(path.resolve(__dirname, '..', 'persona-forge.plugin.js'), 'utf8');
const start = src.indexOf('function modelText(r) {');
const end = src.indexOf("const asText = (v) =>");
let replies = [];
const ctx = { console, setTimeout, clearTimeout, AUX_TIMEOUT_MS: 1000, Risuai: { runLLMModel: async () => replies.shift() } };
vm.createContext(ctx);
vm.runInContext(src.slice(start, end) + '\nthis.P = parseJsonLoose; this.J = auxJson; this.S = stripThoughts;', ctx);
const { P, J } = ctx;
let n = 0; const ok = (v, l) => { assert(v, l); n++; };

const good = '{"look":"- Hair: black","past":"Born in {city}."}';
ok(P(`<Thoughts>\nI should output {"look": ...} with keys {look, past}.\nDraft: {"look":"draft"}\n</Thoughts>\n${good}`).look === '- Hair: black', 'Thoughts with JSON draft');
ok(P(`<Thoughts>\nkeys { look }\n</Thoughts>\n\n\`\`\`json\n${good}\n\`\`\``).past === 'Born in {city}.', 'Thoughts + fence + braces in value');
ok(P(`<think>plan {x}</think>${good}`).look === '- Hair: black', 'think tag');
ok(P(`Here is the persona:\n${good}\nHope this helps {smile}`).look === '- Hair: black', 'prose around');
ok(P('{"a":"line1\nline2",}').a === 'line1\nline2', 'raw newline + trailing comma');
ok(P(`<Thoughts>\nonly thinking {"look":"x"} and cut off`) === null, 'unclosed thoughts ignored');
ok(P(`some lost thought {a} </think>\n${good}`).look === '- Hair: black', 'stray closing tag');
ok(P('no json') === null, 'no json');

(async () => {
  replies = [{ type: 'success', result: `<Thoughts>\n{"look":"draft"} {oops\n</Thoughts>\n${good}` }];
  ok((await J('s', 'u')).look === '- Hair: black', 'auxJson success with Thoughts');
  replies = [{ type: 'fail', result: 'Error 429: quota' }];
  await assert.rejects(J('s', 'u'), /요청이 실패했습니다: Error 429/); n++;
  replies = [{ type: 'success', result: '<Thoughts>\nlong thinking...' }, { type: 'success', result: '<Thoughts>\nstill' }];
  await assert.rejects(J('s', 'u'), /생각 글뿐이거나 비어/); n++;
  replies = [{ type: 'success', result: 'sorry' }, { type: 'success', result: good }];
  ok((await J('s', 'u')).look === '- Hair: black', 'retry works');
  console.log(`thoughts.cjs: ${n} checks passed`);
})().catch((e) => { console.error(e); process.exit(1); });
