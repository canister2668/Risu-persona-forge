// 1.0.2 linked modules: chat.modules gets the applied version's modules; switching/unbinding removes only the forge's own.
const assert = require('assert');
const pf = require('../persona-forge.plugin.js');
const settings = { inject: {}, links: {} }; pf._set(settings);
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const cur = { ci: 0, chi: 0, chat: { id: 'c1', modules: ['user-own'] } };
pf.setChatModules(cur, [{ id: 'rean', name: '린' }]);
ok(cur.chat.modules.join() === 'user-own,rean', 'added');
ok(settings.chatMods.c1.join() === 'rean', 'remembered');
pf.setChatModules(cur, [{ id: 'other' }]);
ok(cur.chat.modules.join() === 'user-own,other', 'switch removes ours only');
pf.setChatModules(cur, []);
ok(cur.chat.modules.join() === 'user-own' && !settings.chatMods.c1, 'unbind clears');
const cur2 = { ci: 0, chi: 1, chat: { id: 'c2', modules: ['rean'] } };   // user switched it on by hand before
pf.setChatModules(cur2, [{ id: 'rean' }]); pf.setChatModules(cur2, []);
ok(cur2.chat.modules.join() === 'rean', 'hand-enabled module survives');
const p = { ...pf.BLANK, name: '린 슈바르처', nameOnly: true, look: 'long text', lang: 'ko' };
ok(pf.composePersona(p).trim().split('\n').length === 1 && pf.composePersona(p).includes('린 슈바르처'), 'name-only sheet');
console.log(JSON.stringify({ ok: true, checks: n }));
