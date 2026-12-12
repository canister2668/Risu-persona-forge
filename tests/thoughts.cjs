// Aux replies from reasoning models: <Thoughts> blocks with braces/JSON drafts, fail results, prose around JSON.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const src = fs.readFileSync(path.resolve(__dirname, '..', 'persona-forge.plugin.js'), 'utf8');
const start = src.indexOf('// Text of one stream chunk');
const end = src.indexOf("// Models sometimes send a section");
let replies = [];
const ctx = { console, setTimeout, clearTimeout, ReadableStream, AUX_TIMEOUT_MS: 1000, Risuai: { runLLMModel: async () => replies.shift() } };
vm.createContext(ctx);
vm.runInContext(src.slice(start, end) + '\nthis.P = parseJsonLoose; this.J = auxJson; this.S = stripThoughts;', ctx);
const srcText = src.slice(src.indexOf('// Models sometimes send a section'), src.indexOf('const SECTION_EN'));
vm.runInContext(srcText + '\nthis.T = asText;', ctx);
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
// Not valid JSON: strict parse refuses, loose parse (after the retry) reads it.
const inner = '{"look":"- Hair: 은발","personality":"- 말투: "~했어" 같은 반말","past":"평범."}';
ok(P(inner) === null && P(inner, true).personality === '- 말투: "~했어" 같은 반말', 'unescaped inner quotes');
ok(P('{“look”:“- Hair: 은발”,“past”:“평범”}', true).past === '평범', 'curly quotes');
{ const r = P('{"look":"- Hair: a","past":"어린 시절 그는', true); ok(r.look === '- Hair: a' && !('past' in r), 'cut-off last value dropped'); }
{ const r = P('{"look":"silver hair","past":', true); ok(r.look === 'silver hair' && !('past' in r), 'key without a value dropped'); }
ok(P('<think>a</think><analysis>{"look":"draft"}') === null && P('<think>a</think><analysis>{"look":"draft"}', true) === null, 'draft in a following unclosed thought block ignored');
ok(P('{"past":"He studied <thinking> machines."}').past === 'He studied <thinking> machines.', 'thought tag in a value, no leading thoughts');
ok(P('{"look":"a <think>b</think> c"}').look === 'a <think>b</think> c', 'closed thought tags inside a value kept');
ok(P('<Thoughts>\nx\n</Thoughts>\n{"look":"a <think>b</think> c"}').look === 'a <think>b</think> c', 'closed thought tags inside a value after thoughts kept');
{ const r = P('{"look":"a, "past": b","job":"x"}', true); ok(r.look === 'a, "past": b' && r.job === 'x' && !('past' in r), 'key-like text inside a value is not a key'); }
{ const r = P('{“look”:{“Hair”:“black”},“past”:“p”}', true); ok(r.look.Hair === 'black' && r.past === 'p' && !('Hair' in r), 'nested object with curly quotes'); }
{ const r = P('{“age”:01,“look”:“silver”}', true); ok(r.age === '01' && r.look === 'silver', 'leading-zero number kept as text'); }
ok(P('{“known”:“false”}', true).known === 'false', 'string known passes through (auxCanon normalizes)');
{ const r = P('{"look":"a "q" b","extra":"c"}', true, ['look']); ok(r.look === 'a "q" b' && !('extra' in r), 'keys filter on loose read'); }
// Re-review cases.
ok(P('{"known":false,"look":{"past":"draft"},"age":"cut') === null, 'child of a cut-off object is not an answer');
{ const r = P('{"look":{"Hair":"black"},"past":"cut', true); ok(r.look.Hair === 'black' && !('past' in r) && !('Hair' in r), 'complete nested value kept from a cut-off reply'); }
ok(P('{"Hair":"black"}', false, ['look']) === null, 'object without requested keys is not an answer');
{ const r = P('{"look":"ok","past"', true); ok(r.look === 'ok' && Object.keys(r).length === 1, 'key cut before its colon'); }
{ const r = P('{"look":"ok","past":"James\'', true); ok(r.look === 'ok' && !('past' in r), 'other quote kind does not close a value'); }
{ const r = P('{"look":"ok","past":"abc\\"', true); ok(r.look === 'ok' && !('past' in r), 'escaped quote does not close a value'); }
ok(P('{"look":"He said “hi”', true) === null, 'curly quote does not close a straight-quoted value');
ok(P('<think>a</think><think>x<think>y</think>{"look":"draft"}') === null && P('<think>a</think><think>x<think>y</think>{"look":"draft"}', true) === null, 'nested unclosed thought block');
ok(P('<think>a</think>{"look":"draft"}</think>') === null && P('<think>a</think>{"look":"draft"}</think>', true) === null, 'object before a stray closing tag is thought text');
{ const r = P('{"look":"a, "Hair": "black" b"}', true, ['look']); ok(r.look === 'a, "Hair": "black" b', 'key-like text after a comma inside a value'); }
{ const r = P('{"look":"a, "past": "b" c"}', true); ok(r.look === 'a, "past": "b" c' && !('past' in r), 'quoted key-like text inside a value'); }
{ const r = P('{"look":"He said “hi”","past":"cut', true); ok(r.look === 'He said “hi”', 'curly quotes inside a value kept'); }
{ const r = P('{"look":["He said “hi”"],"past":"cut', true); ok(r.look[0] === 'He said “hi”', 'curly quotes inside a nested value kept'); }
ok(P('Here: {"look":"a <think>b</think> c"}').look === 'a <think>b</think> c', 'thought tags in a value after prose');
{ const r = P("{'look':'I'm tall','past':'x'}", true); ok(r.look === "I'm tall" && r.past === 'x', 'apostrophe inside a single-quoted value'); }
ok(ctx.T({ Hair: '', Eyes: 'red' }) === '- Eyes: red' && ctx.T({ Hair: '' }) === '', 'empty sub-values dropped');
// Third review.
{ const r = P("{'look':'x','known':'false',}", true); ok(r.look === 'x' && r.known === 'false', 'single-quoted value before ",}"'); }
{ const r = P("{'look':'a','past':'b',}", true); ok(r.past === 'b', 'last value before ",}" kept'); }
ok(P('OK <think>{"look":"draft"}</think>{"look":"real"}').look === 'real', 'closed thought block after prose skipped');
ok(P('【思考】<think>x</think>{"look":"ok"}').look === 'ok', 'closed thought block after other text');
ok(P('{“look”:“He said "hi"', true) === null, 'straight quote does not close a curly-quoted value');
ok(P('Here: {"look":"a </think> b"}').look === 'a </think> b', 'closing tag inside a value after prose');
ok(P('{"look":"good"}\n<think>more thinking {"look":"draft"}').look === 'good', 'answer before an unclosed later thought block');
{ const r = P('{"look":"x","age":1e1,"known":false,', true); ok(r.age === 10 && r.known === false, 'exponent number'); }
ok(P("{'look':'C:\\Users\\Jane'}", true).look === 'C:\\Users\\Jane', 'unknown escapes kept');
{ const big = '<think '.repeat(8000), t0 = Date.now(); P(big, true); ok(Date.now() - t0 < 300, 'no quadratic slowdown on unclosed tag text (' + (Date.now() - t0) + 'ms)'); }
{ const big = '<Thoughts>' + 'x {a} '.repeat(20000) + '</Thoughts>' + '{"look":"' + 'y'.repeat(50000) + '"}', t0 = Date.now(); ok(P(big).look.length === 50000 && Date.now() - t0 < 300, 'long reply parsed fast (' + (Date.now() - t0) + 'ms)'); }
ok(P('{"look":"- Hair: a, \\"Eyes\\": no","known":false}', true).known === false, 'boolean value');
ok(P('<Thoughts>\nplan\n</Thoughts>\n{"look":"- Hair","past":"He studied <thinking> machines."}').past === 'He studied <thinking> machines.', 'thought tag inside a value');
ok(P('"{\\"look\\":\\"- Hair\\"}"').look === '- Hair', 'JSON sent as a string');
ok(ctx.T({ Hair: 'silver', Eyes: ['red', 'sharp'] }) === '- Hair: silver\n- Eyes: red; sharp', 'object section to bullet lines');
ok(ctx.T(['- a', { Hair: 'b' }]) === '- a\n- Hair: b', 'array with objects');
ok(ctx.T({ skills: [{ name: 'A', desc: 'B' }] }) === '- skills: name: A, desc: B', 'array of objects inside an object');

(async () => {
  replies = [{ type: 'success', result: `<Thoughts>\n{"look":"draft"} {oops\n</Thoughts>\n${good}` }];
  ok((await J('s', 'u')).look === '- Hair: black', 'auxJson success with Thoughts');
  replies = [{ type: 'fail', result: 'Error 429: quota' }];
  await assert.rejects(J('s', 'u'), /요청이 실패했습니다: Error 429/); n++;
  replies = [{ type: 'success', result: '<Thoughts>\nlong thinking...' }, { type: 'success', result: '<Thoughts>\nstill' }];
  await assert.rejects(J('s', 'u'), /생각 글뿐이거나 비어/); n++;
  replies = [{ type: 'success', result: 'sorry' }, { type: 'success', result: good }];
  ok((await J('s', 'u')).look === '- Hair: black', 'retry works');
  replies = [{ type: 'success', result: inner }, { type: 'success', result: good }];
  ok((await J('s', 'u')).look === '- Hair: black', 'invalid first reply still retried before loose read');
  // Provider plugins that stream: Risu passes {type:'streaming', result: ReadableStream of {"0": text so far}}.
  const stream = (chunks) => new ReadableStream({ start(c) { for (const x of chunks) c.enqueue(x); c.close(); } });
  replies = [{ type: 'streaming', result: stream([{ 0: '<Thoughts>\n\nplan {x}' }, { 0: '<Thoughts>\n\nplan {x}\n\n</Thoughts>\n\n{"look":"- Ha' }, { 0: '<Thoughts>\n\nplan {x}\n\n</Thoughts>\n\n' + good }]) }];
  ok((await J('s', 'u')).look === '- Hair: black', 'streamed provider-plugin reply');
  replies = [{ type: 'streaming', result: stream(['{"look":', '"- Hair: black"}']) }];
  ok((await J('s', 'u')).look === '- Hair: black', 'streamed plain string chunks');
  replies = [{ type: 'fail', result: stream(['quota exceeded']) }];
  await assert.rejects(J('s', 'u'), /요청이 실패했습니다: quota exceeded/); n++;
  // Timeout cancels a stream that never ends and releases its lock; a stream that arrives late is cancelled too.
  let cancelled = 0;
  const endless = () => new ReadableStream({ pull: () => new Promise(() => {}), cancel: () => { cancelled++; } });
  const s1 = endless();
  replies = [{ type: 'streaming', result: s1 }];
  await assert.rejects(J('s', 'u'), /120초/); n++;
  await new Promise((r) => setTimeout(r, 20));
  ok(cancelled === 1 && !s1.locked, 'timed-out stream cancelled and unlocked');
  const s2 = endless();
  ctx.Risuai.runLLMModel = () => new Promise((r) => setTimeout(() => r({ type: 'streaming', result: s2 }), 1500));
  await assert.rejects(J('s', 'u'), /120초/); n++;
  await new Promise((r) => setTimeout(r, 700));
  ok(cancelled === 2 && !s2.locked, 'late stream cancelled and unlocked');
  ctx.Risuai.runLLMModel = async () => replies.shift();
  replies = [{ type: 'success', result: inner }, { type: 'success', result: inner }];
  ok((await J('s', 'u')).past === '평범.', 'loose read after a failed retry');
  console.log(`thoughts.cjs: ${n} checks passed`);
})().catch((e) => { console.error(e); process.exit(1); });
