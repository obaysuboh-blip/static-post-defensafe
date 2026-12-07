/* Quick health check: node tools/check.js
   - syntax of every script, - en/ar keys match, - every t('key') used in code exists. */
const fs = require('fs'), path = require('path'), root = path.join(__dirname, '..');
let bad = 0; const fail = m => { bad++; console.log('FAIL', m); };
for (const f of ['app.js', 'data.js', 'remote.js', 'php/remote.js', 'i18n.js', 'api/users.js']) { try { new Function(fs.readFileSync(path.join(root, f), 'utf8').replace(/^export\s+/gm, '')); } catch (e) { if (!/import|export|await/.test(e.message)) fail(f + ': ' + e.message); } }
global.window = global; eval(fs.readFileSync(path.join(root, 'i18n.js'), 'utf8'));
const en = Object.keys(T.en), ar = Object.keys(T.ar);
en.filter(k => !(k in T.ar)).forEach(k => fail('missing in ar: ' + k)); ar.filter(k => !(k in T.en)).forEach(k => fail('missing in en: ' + k));
const src = ['app.js', 'remote.js'].map(f => fs.readFileSync(path.join(root, f), 'utf8')).join('\n');
const dyn = ['gs_', 'r_', 'rh_', 'rs_', 'v_', 'ws_', 'sg_', 'g_', 'q_', 'k_', 'pt_', 'rk'];
new Set([...src.matchAll(/\bt\(\s*'([A-Za-z_0-9]+)'/g)].map(m => m[1])).forEach(k => { if (!(k in T.en) && !dyn.includes(k)) fail('t() key not defined: ' + k); });
const unusedKeys = en.filter(k => !src.includes("'" + k + "'") && !src.includes('"' + k + '"') && !dyn.some(p => k.startsWith(p)));
if (unusedKeys.length) console.log('note: keys never referenced by name (may be dynamic):', unusedKeys.join(', '));
console.log(bad ? bad + ' problem(s)' : 'all checks passed'); process.exit(bad ? 1 : 0);
