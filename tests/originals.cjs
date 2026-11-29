// Drive the installed plugin's controls with API-v3 snapshots and isolated browser storage.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, colorScheme: 'light' });
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.route('http://localhost/**', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="ko"><body></body></html>' }));
    await page.goto('http://localhost/');
    await page.evaluate(() => {
      const db = {
        personas: [{ id: 'global', name: '전역' }, { id: 'local', name: '채팅용' }, { name: '옛 원본' }],
        selectedPersona: 0, username: '전역', personaPrompt: '전역 설명',
        enabledModules: ['manual'],
        modules: [{ id: 'old', name: '이전' }, { id: 'new', name: '기록' }, { id: 'manual', name: '직접 켬' }],
      };
      const chats = [{ id: 'one', name: '첫 채팅', messagesFullyLoaded: false, modules: ['chat-only', 'old'], message: [{ role: 'user', data: '이전 대화' }] }, { id: 'two', modules: [] }];
      const initial = { chatMods: { one: ['old'] }, personaMods: { removed: [{ id: 'old', name: '이전' }] } };
      const storage = new Map([['persona_forge:v1', initial], ['persona_forge:inject', { one: { name: '예전 주입', text: '예전 설명' } }]]);
      const fixture = window.fixture = { db, chats, storage, hidden: 0, moduleReads: 0, dbWrites: [], chatWrites: 0 };
      window.Risuai = {
        pluginStorage: {
          getItem: async (k) => structuredClone(storage.get(k)),
          setItem: async (k, v) => storage.set(k, structuredClone(v)),
          removeItem: async (k) => storage.delete(k),
        },
        backgroundModels: () => {}, // Unknown API keys on stock are proxy functions.
        getColorScheme: async () => {
          if (fixture.schemeError) throw Error('unavailable');
          return { name: 'host', scheme: { type: fixture.hostScheme || 'dark' } };
        },
        getDatabase: async (keys) => {
          if (keys.includes('modules')) fixture.moduleReads++;
          return Object.fromEntries(keys.map((k) => [k, structuredClone(db[k])]));
        },
        setDatabase: async (patch) => { fixture.dbWrites.push(Object.keys(patch)); Object.assign(db, structuredClone(patch)); },
        getCurrentCharacterIndex: async () => 0, getCurrentChatIndex: async () => 0,
        getCharacter: async () => ({ chaId: 'bot', name: '봇' }),
        getChatFromIndex: async (_, index) => structuredClone(chats[index]),
        setChatToIndex: async (_, index, chat) => { fixture.chatWrites++; chats[index] = structuredClone(chat); },
        getRootDocument: async () => null, registerSetting: async () => {}, registerButton: async () => {},
        addRisuReplacer: async () => {}, addRisuScriptHandler: async (mode, cb) => { if (mode === 'input') fixture.input = cb; }, onUnload: async () => {},
        readImage: async () => null, showContainer: async () => {}, hideContainer: async () => { fixture.hidden++; },
      };
    });
    await page.addScriptTag({ path: path.join(__dirname, '..', 'persona-forge.plugin.js') });
    const open = (quick = false) => page.evaluate((quick) => __personaForge.openForge({ quick }), quick);
    const click = (sel) => page.locator(sel).click();
    const settings = () => page.evaluate(() => fixture.storage.get('persona_forge:v1'));
    await page.waitForFunction(() => typeof fixture.input === 'function');
    await page.evaluate(() => fixture.input('첫 입력'));
    await open();
    assert.equal(await page.evaluate(() => fixture.chatWrites), 0, 'input and opening a partial chat must never write it');
    assert.deepEqual((await settings()).chatMods.one, ['old']);
    await page.evaluate(() => { delete fixture.chats[0].messagesFullyLoaded; });
    await open();
    assert.deepEqual((await settings()).personaMods, {});
    const rootScheme = () => page.evaluate(() => [
      document.documentElement.style.colorScheme, getComputedStyle(document.documentElement).colorScheme,
    ]);
    assert.deepEqual(await rootScheme(), ['', 'normal'], 'dark stock leaves the root scheme unset');
    for (const theme of ['light', 'dark', 'auto', 'light']) {
      await click('#theme');
      await page.waitForFunction((v) => fixture.storage.get('persona_forge:v1').theme === v, theme);
      assert.deepEqual(await rootScheme(), ['', 'normal'], 'content toggle must preserve the host root scheme');
      const control = await page.locator('.app input:not([type="hidden"])').first().evaluate(el => getComputedStyle(el).colorScheme);
      assert.equal(control, theme === 'auto' ? 'light' : theme);
    }
    for (const [fork, hostScheme, schemeError, expected] of [
      [false, 'light', false, 'light'], [false, 'dark', false, ''],
      [true, 'dark', false, 'dark'], [true, 'light', false, 'light'],
      [true, 'light', true, 'dark'], [false, 'light', true, ''],
    ]) {
      await page.evaluate(({ fork, hostScheme, schemeError }) => {
        Risuai.backgroundModels = fork ? {} : () => {};
        Object.assign(fixture, { hostScheme, schemeError });
      }, { fork, hostScheme, schemeError });
      await open();
      assert.deepEqual(await rootScheme(), [expected, expected || 'normal']);
      assert.equal(await page.locator('.app').evaluate(el => getComputedStyle(el).colorScheme), 'light');
    }
    assert.equal((await settings()).theme, 'light');
    await click('[data-tab="persona"]');
    await click('[data-pmods="local"]');
    await click('[data-pmodedit="local"]');
    await page.locator('#ml input[value="new"]').check();
    await page.locator('#ml input[value="manual"]').check();
    await click('#mok');
    await page.waitForFunction(() => fixture.storage.get('persona_forge:v1').personaMods.local?.length === 2);
    assert.deepEqual((await settings()).personaMods.local.map((m) => m.name).sort(), ['기록', '직접 켬'].sort());
    const globalBefore = await page.evaluate(() => structuredClone(fixture.db));
    await open(true);
    assert.match(await page.locator('#ql').innerText(), /보관함/);
    assert.match(await page.locator('#ql').innerText(), /리스 페르소나/);
    await click('[data-qp="local"]');
    await page.waitForFunction(() => fixture.hidden === 1);
    const state = await page.evaluate(() => ({
      db: fixture.db, chats: fixture.chats, dbWrites: fixture.dbWrites, reads: fixture.moduleReads,
      inject: fixture.storage.get('persona_forge:inject'), chatWrites: fixture.chatWrites,
    }));
    assert.equal(state.chats[0].bindedPersona, 'local');
    assert.deepEqual(state.chats[0].modules, ['chat-only'], 'explicit use cleans only legacy forge-owned chat modules');
    assert.deepEqual(state.chats[0].message, [{ role: 'user', data: '이전 대화' }]);
    assert.deepEqual((await settings()).globalMods, ['new']);
    assert.ok(!(await settings()).chatMods?.one?.length);
    assert.deepEqual(state.chats[1], { id: 'two', modules: [] });
    assert.deepEqual(state.db, { ...globalBefore, enabledModules: ['manual', 'new'] });
    assert.ok(state.dbWrites.length > 0 && state.dbWrites.every(keys => keys.join() === 'enabledModules'));
    assert.deepEqual(state.inject, {});
    assert.equal(state.reads, 1);
    await open();
    await click('[data-tab="persona"]');
    const moduleEdit = page.locator('[data-pmodedit="local"]');
    if (!await moduleEdit.isVisible()) await click('[data-pmods="local"]');
    await moduleEdit.click();
    await page.locator('#ml input[value="old"]').check();
    await click('#mok');
    await page.waitForFunction(() => fixture.db.enabledModules.includes('old'));
    assert.deepEqual((await settings()).globalMods.slice().sort(), ['new', 'old'], 'active edit takes effect before sending');
    assert.equal(await page.evaluate(() => fixture.chatWrites), state.chatWrites, 'active picker edit never writes the chat');
    await open(true);
    await click('#qunbind');
    await page.waitForFunction(() => fixture.hidden === 2);
    assert.deepEqual(await page.evaluate(() => fixture.chats[0].modules), ['chat-only']);
    assert.deepEqual(await page.evaluate(() => fixture.db.enabledModules), ['manual']);
    await open();
    await click('[data-tab="vault"]');
    await click('summary[aria-label="백업·가져오기"]');
    const [download] = await Promise.all([page.waitForEvent('download'), click('[data-export=""]')]);
    const backup = JSON.parse(await fs.readFile(await download.path(), 'utf8'));
    assert.deepEqual(backup.profiles, []);
    assert.deepEqual(backup.personaMods, (await settings()).personaMods);
    await page.evaluate(() => { fixture.storage.get('persona_forge:v1').personaMods = {}; });
    await open();
    backup.personaMods.missing = [{ id: 'old', name: '이전' }];
    const stats = await page.evaluate((v) => __personaForge.importProfiles(JSON.stringify(v)), backup);
    assert.equal(stats.originals, 1);
    assert.equal(stats.skippedOriginals, 1);
    assert.deepEqual((await settings()).personaMods, { local: backup.personaMods.local });
    // A newly created stock persona can lack an ID. Allocate it only for the intended row.
    await open(true);
    await click('[data-qp=""][data-index="2"]');
    await page.waitForFunction(() => fixture.hidden === 3);
    const legacy = await page.evaluate(() => ({ db: fixture.db, id: fixture.chats[0].bindedPersona }));
    assert.ok(legacy.id);
    assert.equal(legacy.db.personas[2].id, legacy.id);
    assert.deepEqual(legacy.db.personas[0], globalBefore.personas[0]);
    assert.equal(legacy.db.selectedPersona, globalBefore.selectedPersona);
    // Two vault versions can point at the same Risu entry. Only the selected version is bound.
    await page.evaluate(async () => {
      const p = { name: '연우', personaId: 'local', portraitMode: 'manual' };
      const image = await new Promise(resolve => document.createElement('canvas').toBlob(resolve));
      Risuai.readImage = async () => new Uint8Array(await image.arrayBuffer());
      await __personaForge.saveProfile({ ...p, id: 'city', label: '도시 기록', job: '기자', icon: 'assets/city.png', modules: [{ id: 'new', name: '기록' }] });
      await __personaForge.saveProfile({ ...p, id: 'coast', label: '해안 기록', job: '선장', modules: [{ id: 'old', name: '이전' }] });
      fixture.storage.set('persona_forge:inject', { one: { name: '이전 주입', text: '이전 설명', modules: [{ id: 'old', name: '이전' }] } });
    });
    await open();
    await click('[data-tab="vault"]');
    const cityRow = page.locator('.vault-row').filter({ has: page.locator('[data-vbind="city"]') });
    const coastRow = page.locator('.vault-row').filter({ has: page.locator('[data-vbind="coast"]') });
    await cityRow.locator('.ava img').waitFor();
    assert.equal(await coastRow.locator('.ava svg').count(), 1, 'empty portrait uses the shared icon');
    assert.match(await cityRow.innerText(), /모듈 1개/);
    assert.equal(await cityRow.locator('[data-del]').isVisible(), false);
    await click('[data-vbind="city"]');
    await cityRow.locator('.vault-bound').waitFor();
    assert.equal(await coastRow.locator('.vault-bound').count(), 0);
    assert.equal(await page.evaluate(() => fixture.chats[0].bindedPersona), 'local');
    assert.deepEqual(await page.evaluate(() => fixture.db.enabledModules), ['manual', 'new']);
    assert.equal(await page.evaluate(() => fixture.storage.get('persona_forge:inject').one), undefined);
    assert.deepEqual(await page.evaluate(() => fixture.db.personas[0]), globalBefore.personas[0]);
    const firstSheet = await page.evaluate(() => fixture.db.personas.find(p => p.id === fixture.chats[0].bindedPersona).personaPrompt);
    await page.evaluate(() => { Risuai.getCurrentChatIndex = async () => 1; });
    await open();
    await click('[data-vbind="coast"]');
    await coastRow.locator('.vault-bound').waitFor();
    assert.equal(await cityRow.locator('.vault-bound').count(), 0);
    assert.deepEqual(await page.evaluate(() => fixture.db.enabledModules), ['manual', 'old']);
    const [first, second] = await page.evaluate(() => fixture.chats.map(c => fixture.db.personas.find(p => p.id === c.bindedPersona)));
    assert.notEqual(first.id, second.id);
    assert.equal(first.personaPrompt, firstSheet, 'binding a different version in chat 2 preserves chat 1 persona');
    assert.notEqual(first.personaPrompt, second.personaPrompt);
    await open(true);
    assert.equal(await page.locator('[data-qv="city"]').isEnabled(), true);
    assert.equal(await page.locator('[data-qv="coast"]').isDisabled(), true);
    assert.deepEqual(errors, []);
    console.log('originals.cjs: theme, picker, quick binding, active edit, legacy cleanup, global ownership, backup/import, pruning, legacy IDs and vault row binding passed');
  } finally { await browser.close(); }
})().catch((err) => { console.error(err); process.exitCode = 1; });
