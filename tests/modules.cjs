// Plan global module ownership without modifying either the previous snapshot or manual selections.
const assert = require('assert');
const pf = require('../persona-forge.plugin.js');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const initial = ['user-own'];
const first = pf.planEnabledModules(initial, [], [{ id: 'rean', name: '린' }, { id: 'rean' }]);
ok(first.list.join() === 'user-own,rean' && initial.join() === 'user-own', 'adds each module once to the next snapshot');
ok(first.ours.join() === 'rean', 'only newly enabled ids are owned');
const switched = pf.planEnabledModules(first.list, first.ours, [{ id: 'other' }]);
ok(switched.list.join() === 'user-own,other' && switched.ours.join() === 'other', 'switch removes only ours');
const unchanged = pf.planEnabledModules(switched.list, switched.ours, [{ id: 'user-own' }, { id: 'other' }]);
ok(!unchanged.changed && unchanged.ours.join() === 'other', 'matching manual module is not adopted');
const cleared = pf.planEnabledModules(unchanged.list, unchanged.ours, []);
ok(cleared.list.join() === 'user-own' && cleared.ours.length === 0, 'clear returns hand-enabled baseline');
const p = { ...pf.BLANK, name: '린 슈바르처', nameOnly: true, look: 'long text', lang: 'ko' };
ok(pf.composePersona(p).trim().split('\n').length === 1 && pf.composePersona(p).includes('린 슈바르처'), 'name-only sheet');
console.log(JSON.stringify({ ok: true, checks: n }));
