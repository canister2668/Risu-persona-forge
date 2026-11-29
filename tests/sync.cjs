// Use the same callback order as a stock character send: edit input, assemble lore, then beforeRequest.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '..', 'persona-forge.plugin.js'), 'utf8');
const copy = v => v == null ? v : JSON.parse(JSON.stringify(v));
const a = { id: 'a', name: '가' }, b = { id: 'b', name: '나' };
const db = { personas: [a, b], selectedPersona: 0, enabledModules: ['hand', 'previous'] };
const prefs = { quickMenu: false, links: {}, personaMods: { a: [a], b: [b, { id: 'hand', name: '수동' }] }, globalMods: ['previous'] };
const storage = { 'persona_forge:v1': prefs };
const user = { role: 'user', chatId: 'u1', data: '질문' };
const reply = { role: 'char', chatId: 'r1', data: '응답' };
const chats = [
  { id: 'one', modules: ['chat-hand'], message: [user, reply] },
  { id: 'two', modules: [], message: [] },
];
let current = 0, chatReads = 0, chatWrites = 0, dbWrites = 0, fail = false, busy = false;
const hooks = {};
let run, failVerification = false;

async function boot({ removalSupported = true } = {}) {
  let ready;
  const registered = new Promise(resolve => { ready = resolve; });
  const host = {
    pluginStorage: { getItem: async k => copy(storage[k]), setItem: async (k, v) => { storage[k] = copy(v); } },
    getCurrentCharacterIndex: async () => 0, getCurrentChatIndex: async () => current,
    getCharacter: async () => ({ chaId: 'bot', name: '봇' }),
    getRootDocument: async () => ({ querySelector: async selector => selector.includes('cancel') ? busy : !busy }),
    getDatabase: async keys => {
      assert.ok(keys.every(k => ['personas', 'selectedPersona', 'enabledModules'].includes(k)), 'sync reads only lightweight DB keys');
      if (failVerification && keys.length === 1 && keys[0] === 'enabledModules') {
        failVerification = false;
        throw Error('test verification lost');
      }
      return Object.fromEntries(keys.map(k => [k, copy(db[k])]));
    },
    setDatabase: async patch => {
      assert.deepEqual(Object.keys(patch), ['enabledModules']);
      if (fail) throw Error('test DB write refused');
      await Promise.resolve();
      db.enabledModules = copy(patch.enabledModules);
      dbWrites++;
    },
    getChatFromIndex: async (_, i) => { chatReads++; return copy(chats[i]); },
    setChatToIndex: async (_, i, v) => { chatWrites++; chats[i] = copy(v); },
    addRisuReplacer: async (mode, cb) => { assert.equal(mode, 'beforeRequest'); hooks.before = cb; },
    addRisuScriptHandler: async (mode, cb) => { assert.equal(mode, 'input'); hooks.input = cb; },
    addRisuChatListener: async (mode, cb) => { hooks[mode] = cb; },
    onUnload: async cb => { hooks.unload = cb; },
    requestPluginPermission: async () => true, registerSetting: async () => ready(), registerButton: async () => {},
  };
  if (removalSupported) {
    host.removeRisuScriptHandler = async (mode, cb) => {
      if (mode === 'input' && hooks.input === cb) delete hooks.input;
    };
    host.removeRisuReplacer = async (mode, cb) => {
      if (mode === 'beforeRequest' && hooks.before === cb) delete hooks.before;
    };
  }
  const testConsole = Object.create(console);
  testConsole.warn = (...args) => {
    // Keep unrelated warnings visible, suppress the deliberately injected write failure.
    if (!args.some(arg => ['test DB write refused', 'test verification lost'].includes(arg?.message))) console.warn(...args);
  };
  const ctx = vm.createContext({ console: testConsole, Risuai: host });
  run = expr => vm.runInContext(expr, ctx);
  run(source);
  await registered;
}
let checks = 0;
function eq(actual, expected, label) { assert.deepEqual(copy(actual), expected, label); checks++; }

(async () => {
  await boot();
  eq(typeof hooks.input, 'function', 'stock addRisuScriptHandler registers editinput');
  db.selectedPersona = 1;
  const originalChats = copy(chats);
  const readsBeforeInput = chatReads;
  const input = await hooks.input(user.data);
  const firstLore = [...db.enabledModules, ...chats[0].modules];
  eq(input, undefined, 'input text passes through unchanged');
  eq(chatReads - readsBeforeInput <= 1, true, 'editinput reads the chat at most once');
  eq(firstLore, ['hand', 'b', 'chat-hand'], 'very first lore assembly after native persona selection');
  eq(storage['persona_forge:v1'].globalMods, ['b'], 'manual global is not adopted');
  const messages = [{ role: 'system', content: 'lore ' + firstLore.join() }, user];
  const writesBefore = dbWrites;
  eq(await hooks.before(copy(messages), 'model'), messages, 'normal request keeps assembled content');
  eq(dbWrites, writesBefore, 'already synced globals are not written twice');
  eq(typeof hooks.output, 'undefined', 'no output sync listener');
  eq(chatWrites, 0, 'normal input and request never write a chat');
  eq(chats, originalChats, 'existing messages intact');

  db.selectedPersona = 0;  // Reroll has no editinput callback; its lore has already been assembled.
  eq(await hooks.before(copy(messages), 'model'), messages, 'reroll leaves preassembled prompt alone');
  eq(db.enabledModules, ['hand', 'a'], 'reroll fallback updates the next assembly');
  eq(chatWrites, 0, 'reroll never writes a chat');
  chats[0].bindedPersona = 'b';
  await hooks.input('bound');
  eq(db.enabledModules, ['hand', 'b'], 'valid binding wins over global');
  chats[0].bindedPersona = 'deleted';
  await hooks.input('deleted');
  eq(db.enabledModules, ['hand', 'a'], 'deleted binding falls back to global');
  current = 1;
  chats[1].bindedPersona = 'b';
  fail = true;
  eq(await hooks.input('failed'), undefined, 'DB failure leaves user input intact');
  eq(db.enabledModules, ['hand', 'a'], 'failed DB write preserves previously enabled modules');
  fail = false;
  await hooks.input('retry');
  eq(db.enabledModules, ['hand', 'b'], 'retry after a failed write safely switches ownership');
  eq(chatWrites, 0, 'switching chats and failures never rewrite message history');
  chats[1].bindedPersona = 'a';
  failVerification = true;
  await hooks.input('readback failure');
  eq(db.enabledModules, ['hand', 'a'], 'host setter completed before readback failed');
  chats[1].bindedPersona = 'b';
  await hooks.input('retry changed selection');
  eq(db.enabledModules, ['hand', 'b'], 'retry cleans the previously unconfirmed owned addition');


  // Simulate abrupt termination, leaving the last persisted global ownership on disk.
  await boot();
  current = 0;
  await hooks.input('after reload');
  eq(db.enabledModules, ['hand', 'a'], 'new instance can reconcile prior saved ownership');
  await run("bindChat('a', [{id:'vault',name:'판 모듈'}])");
  eq(db.enabledModules, ['hand', 'vault'], 'explicit vault selection applies immediately');
  await hooks.input('vault');
  eq(db.enabledModules, ['hand', 'vault'], 'vault modules take precedence over same-id original');
  const explicitWrites = chatWrites;
  await run("applyChatModules([{id:'injected',name:'주입'}], 'one', {text:'설명'})");
  await hooks.input('injection');
  eq(db.enabledModules, ['hand', 'injected'], 'injection keeps its modules across input');
  eq(chatWrites, explicitWrites, 'module-only changes do not rewrite chat');
  busy = true;
  await assert.rejects(run("bindChat('b', originalMods('b'), 'original')"), /응답이 끝난/); checks++;
  eq(storage['persona_forge:inject'].one.text, '설명', 'rejected bind preserves injection');
  busy = false;
  await run("bindChat('b', originalMods('b'), 'original')");
  eq(storage['persona_forge:inject'].one, undefined, 'original binding clears a previous injection');
  eq(db.enabledModules, ['hand', 'b'], 'original binding takes immediate effect');
  eq(chats[0].message, originalChats[0].message, 'explicit bindings preserve messages');
  db.enabledModules.push('also-hand');
  await hooks.unload();
  eq(db.enabledModules, ['hand', 'also-hand'], 'orderly unload removes only forge-owned global ids');
  eq(storage['persona_forge:v1'].globalMods || [], [], 'orderly unload clears persisted ownership');
  eq([typeof hooks.input, typeof hooks.before], ['undefined', 'undefined'], 'orderly unload removes both registered callbacks');
  // A published vault version is also selectable natively. A plain imported copy is not a publication.
  const persisted = storage['persona_forge:v1'];
  delete persisted.personaMods.a;
  persisted.published = { a: 'version' };
  persisted.links = { a: 'version', b: 'version' };
  storage['persona_forge:ids'] = ['version'];
  storage['persona_forge:p:version'] = { id: 'version', personaId: 'a', modules: [{ id: 'published', name: '게시된 판' }] };
  chats[0].bindedPersona = ''; db.selectedPersona = 0;
  await boot();
  await hooks.input('native published');
  eq(db.enabledModules, ['hand', 'also-hand', 'published'], 'native selector resolves the published version');
  await run("saveOriginalMods('a', [])");
  eq(db.enabledModules, ['hand', 'also-hand'], 'empty explicit edit overrides published modules immediately');
  await hooks.input('explicit empty');
  eq(db.enabledModules, ['hand', 'also-hand'], 'empty override remains effective on later input');
  delete storage['persona_forge:v1'].personaMods.b;
  db.selectedPersona = 1;
  await boot();
  await hooks.input('plain import');
  eq(db.enabledModules, ['hand', 'also-hand'], 'plain imported original does not use linked profile modules');
  await boot({ removalSupported: false });
  await run("saveOriginalMods('b', [{id:'optional',name:'선택'}])");
  eq(db.enabledModules, ['hand', 'also-hand', 'optional'], 'input registration works on hosts with no removal APIs');
  await hooks.unload();
  eq(db.enabledModules, ['hand', 'also-hand'], 'missing optional removal APIs do not prevent ownership cleanup');
  console.log(`sync.cjs: ${checks} checks passed`);
})().catch(e => { console.error(e); process.exitCode = 1; });
