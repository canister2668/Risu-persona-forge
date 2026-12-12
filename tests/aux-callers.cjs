// auxTranslate / auxSplit / auxCanon with broken or empty aux replies: nothing is blanked, nothing empty counts as success.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.resolve(__dirname, '..', 'persona-forge.plugin.js'), 'utf8');
const checks = [];
function ok(v, label) { assert(v, label); checks.push(label); }

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await (await browser.newContext()).newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('http://localhost/**', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="ko"><body></body></html>' }));
    await page.goto('http://localhost/');
    await page.evaluate(() => {
      const storage = new Map();
      window.replies = [];
      window.Risuai = {
        pluginStorage: { getItem: async (k) => storage.get(k), setItem: async (k, v) => storage.set(k, v) },
        addRisuReplacer: async () => {}, registerSetting: async () => {}, registerButton: async () => {}, getRootDocument: async () => null,
        getDatabase: async () => ({ personas: [], selectedPersona: -1 }), showContainer: async () => {}, hideContainer: async () => {},
        getCurrentCharacterIndex: async () => 0, getCurrentChatIndex: async () => 0, getChatFromIndex: async () => null,
        getCharacter: async () => null, readImage: async () => null,
        runLLMModel: async () => ({ type: 'success', result: window.replies.shift() ?? '' }),
      };
    });
    await page.addScriptTag({ content: source });
    // Both the first reply and the retry are given, so the loose read after the retry is exercised.
    const run = (fn, args, both) => page.evaluate(async ([fn, args, both]) => {
      window.replies = [both, both];
      try { return { v: await __personaForge[fn](...args) }; } catch (e) { return { err: e.message }; }
    }, [fn, args, both]);

    const draft = { name: 'A', look: 'original look', past: 'old past', personality: 'calm' };
    let r = await run('auxTranslate', [draft, 'ko'], '{"look":"번역","past"');
    ok(r.v && r.v.look === '번역' && !('past' in r.v), 'translate: key cut before colon keeps past');
    r = await run('auxTranslate', [draft, 'ko'], '{"look":"번역","past":"James\'');
    ok(r.v && !('past' in r.v), 'translate: unclosed value keeps past');
    r = await run('auxTranslate', [draft, 'ko'], '{"look":"번역","past":""}');
    ok(r.v && !('past' in r.v), 'translate: empty value keeps past');
    r = await run('auxTranslate', [draft, 'ko'], '{"look":{"Hair":"black"},"past":"cut');
    ok(r.v && r.v.look === '- Hair: black' && !('past' in r.v), 'translate: nested value from a cut-off reply');

    r = await run('auxSplit', ['memo', 'en'], "{'look':'ok','past':[]}");
    ok(r.v && r.v.look === 'ok' && !('past' in r.v), 'split: empty list does not clear past');
    r = await run('auxSplit', ['memo', 'en'], '{"Hair":"black"}');
    ok(r.err && /JSON/.test(r.err), 'split: object without requested keys is a failure');

    const filled = await page.evaluate(() => [
      __personaForge.splitFilled({ gender: 'none' }, { name: 'A' }),
      __personaForge.splitFilled({ gender: 'none', name: 'A' }, { name: 'A' }),
      __personaForge.splitFilled({ name: 'B' }, { name: '' }),
      __personaForge.splitFilled({ gender: 'female', look: 'x' }, { name: 'A' }),
    ]);
    ok(filled.join() === 'false,false,true,true', 'split: default choices or an existing name alone are not an extraction');

    const canonDraft = { name: 'A', canon: 'Work', canonMode: 'canon' };
    r = await run('auxCanon', [canonDraft, ''], '{“known”:“false”}');
    ok(r.v === null, 'canon: string "false" is unknown');
    r = await run('auxCanon', [canonDraft, ''], '{"known":true,"name":"A"}');
    ok(r.v === null, 'canon: name alone fills nothing when a name is set');
    r = await run('auxCanon', [canonDraft, ''], '{"known":true,"look":{"Hair":""}}');
    ok(r.v === null, 'canon: empty nested value fills nothing');
    r = await run('auxCanon', [canonDraft, ''], '{"known":true,"look":"- Hair: red"}');
    ok(r.v && r.v.look === '- Hair: red', 'canon: real value applied');

    ok(!errors.length, 'no page errors: ' + errors.join('; '));
    console.log(JSON.stringify({ ok: true, checks: checks.length }));
  } finally { await browser.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
