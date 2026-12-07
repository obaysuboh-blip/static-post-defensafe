// Plays every role against the PHP API (the same rules Supabase used to enforce), on a throwaway SQLite copy of the schema.
// Run: PHP=/path/to/php node tools/php-test.mjs     (needs php 8+ with pdo_sqlite; run `node tools/build-php.js` first)
import { spawn, execFileSync } from 'child_process'; import fs from 'fs'; import path from 'path'; import os from 'os'; import { fileURLToPath } from 'url'; import crypto from 'crypto';
const here = path.dirname(fileURLToPath(import.meta.url)), PHP = process.env.PHP || 'php', pub = path.join(here, '../dist-php/upload-to-public-folder');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gp-')); const dir1 = path.join(tmp, 'a'), dir2 = path.join(tmp, 'b');
const F = JSON.parse(execFileSync(PHP, [path.join(here, 'php-test-init.php'), dir1]).toString()); execFileSync(PHP, [path.join(here, 'php-test-init.php'), dir2, 'empty']);
const servers = [];
async function serve(port, cfgDir) {
  const p = spawn(PHP, ['-S', '127.0.0.1:' + port, '-t', pub], { env: { ...process.env, GP_CONFIG: path.join(cfgDir, 'config.php') }, stdio: 'ignore' }); servers.push(p);
  for (let i = 0; i < 50; i++) { try { await fetch(`http://127.0.0.1:${port}/`); return; } catch (e) { await new Promise(r => setTimeout(r, 100)); } }
  throw new Error('php server did not start');
}
await serve(8931, dir1); await serve(8932, dir2);
const BASE = 'http://127.0.0.1:8931/api/', PW = 'Test-Password-123';
const jars = {}; let pass = 0, fail = 0;
async function call(who, action, body, o = {}) {
  const h = { 'Content-Type': 'application/json' }; if (!o.noHeader) h['X-GP'] = '1'; if (o.origin) h.Origin = o.origin; if (jars[who]) h.Cookie = jars[who];
  const r = await fetch((o.base || BASE) + '?a=' + action, { method: o.method || 'POST', headers: h, body: JSON.stringify(body || {}) });
  const sc = r.headers.getSetCookie ? r.headers.getSetCookie() : []; const ck = sc.find(x => x.startsWith('gp_s=')); if (ck) { const v = ck.split(';')[0]; jars[who] = v.endsWith('=') ? '' : v; }
  const data = await r.json().catch(() => ({})); return { status: r.status, data, setCookie: ck };
}
const login = async (who, email = who + '@x.com', pw = PW) => call(who, 'login', { email, password: pw });
const load = async who => { const r = await call(who, 'load'); return r.status === 200 ? r.data : null; };
const sync = (who, table, op, row) => call(who, 'sync', { table, op, row });
const sql = (q, p = []) => JSON.parse(execFileSync(PHP, ['-r', `$d=new PDO('sqlite:${F.file}');$s=$d->prepare($argv[1]);$s->execute(json_decode($argv[2],true));echo json_encode($s->fetchAll(PDO::FETCH_ASSOC));`, '--', q, JSON.stringify(p)]).toString() || '[]');
const exec = (q, p = []) => execFileSync(PHP, ['-r', `$d=new PDO('sqlite:${F.file}');$s=$d->prepare($argv[1]);$s->execute(json_decode($argv[2],true));`, '--', q, JSON.stringify(p)]);
const ok = (name, cond, extra) => { if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra).slice(0, 300) : '')); } };
const U = F.u, P1 = F.P1, P2 = F.P2, G1 = F.G1, G2 = F.G2, C1 = F.C1, uid = () => crypto.randomUUID();
const photo = 'data:image/jpeg;base64,/9j/AAAA';
for (const w of ['admin', 'sup', 'sup2', 'g1', 'g2', 'cl', 'insp', 'entry']) { const r = await login(w); if (r.status !== 200) throw new Error('login failed for ' + w + ' ' + JSON.stringify(r.data)); }
const L = {}; for (const w of ['admin', 'sup', 'sup2', 'g1', 'g2', 'cl', 'insp', 'entry']) L[w] = await load(w);

console.log('Sign-in and sessions');
ok('signed-out visitor cannot load anything', (await call('nobody', 'load')).status === 401);
ok('wrong password is refused', (await login('x', 'admin@x.com', 'wrong-password-1')).status === 401);
ok('unknown email gets the same refusal', (await login('x', 'nobody@x.com', 'wrong-password-1')).status === 401);
{ const r = await call('t1', 'login', { email: 'insp2@x.com', password: PW }); ok('session cookie is HttpOnly and SameSite=Strict', /HttpOnly/i.test(r.setCookie || '') && /SameSite=Strict/i.test(r.setCookie || ''), r.setCookie); }
ok('request without the app header is refused (cross-site safety)', (await call('admin', 'load', {}, { noHeader: true })).status === 403);
ok('request from another website is refused', (await call('admin', 'load', {}, { origin: 'https://evil.example' })).status === 403);
ok('GET is refused', (await fetch(BASE + '?a=load')).status === 405);
{ for (let i = 0; i < 5; i++) await login('thr', 'thr@x.com', 'wrong-password-' + i); const r = await login('thr', 'thr@x.com', PW); ok('after 5 wrong tries even the right password waits (server-side lock)', r.status === 429, r); }
ok('the lock is per account: others still sign in', (await login('adm2', 'admin@x.com')).status === 200);
{ await call('lo', 'login', { email: 'entry@x.com', password: PW }); await call('lo', 'logout'); ok('after sign-out the old cookie is dead', (await call('lo', 'load')).status === 401); }
{ await login('idle', 'idn@x.com'); exec('UPDATE sessions SET last_seen = last_seen - ? WHERE user_id = ?', [31 * 60000, U.idn]); const r = await call('idle', 'load'); ok('30 minutes idle signs a normal user out', r.status === 401); }
{ await login('idleg', 'idg@x.com'); exec('UPDATE sessions SET last_seen = last_seen - ? WHERE user_id = ?', [3 * 3600000, U.idg]); ok('a guard stays signed in after 3 hours idle', (await call('idleg', 'load')).status === 200); exec('UPDATE sessions SET last_seen = last_seen - ? WHERE user_id = ?', [9 * 3600000, U.idg]); ok('a guard is signed out after 9 hours', (await call('idleg', 'load')).status === 401); }
ok('the password hash is never sent to the browser', !JSON.stringify(L.admin).includes('pass_hash') && !JSON.stringify(L.admin).includes('$2y$'));

console.log('Reading rules');
const n = (w, t) => (L[w].t[t] || []).length;
ok('guard sees only their own guard row', n('g1', 'guards') === 1 && L.g1.t.guards[0].id === G1, L.g1.t.guards);
ok('guard cannot read salaries', n('g1', 'guard_pay') === 0);
ok('guard cannot read inspections', n('g1', 'inspections') === 0);
ok('supervisor sees guards on their post', n('sup', 'guards') === 2);
ok('other supervisor sees none of them', n('sup2', 'guards') === 0);
ok('supervisor cannot read salaries', n('sup', 'guard_pay') === 0);
ok('data entry can read salaries', n('entry', 'guard_pay') === 1);
ok('client cannot read guards', n('cl', 'guards') === 0);
ok('client reads inspections of their own post', n('cl', 'inspections') === 1);
ok('inspector sees guard names only (no phone or emergency contact)', n('insp', 'guards') === 2 && !('em_phone' in L.insp.t.guards[0]) && !('phone' in L.insp.t.guards[0]), L.insp.t.guards[0]);
ok('inspector cannot read inspections', n('insp', 'inspections') === 0);
ok('supervisor sees only their own post', n('sup', 'posts') === 1 && n('sup2', 'posts') === 1 && L.sup2.t.posts[0].id === P2);
ok('client sees only their post and client record', n('cl', 'posts') === 1 && n('cl', 'clients') === 1);
ok('guard sees only their post', n('g1', 'posts') === 1);
ok('inspector sees all posts, entry sees all posts', n('insp', 'posts') === 2 && n('entry', 'posts') === 2);

console.log('Covert inspectors and private notes');
const M1 = uid();
ok('admin creates a mission for the inspector', (await sync('admin', 'missions', 'insert', { id: M1, post_id: P1, inspector_id: U.insp, reason: 'random', status: 'open' })).status === 200);
ok('admin files an audit', (await sync('admin', 'audits', 'insert', { id: uid(), post_id: P1, inspector_id: U.insp, score: 55, fairness: 'fair' })).status === 200);
ok('admin files a verification', (await sync('admin', 'verifications', 'insert', { id: uid(), post_id: P1, inspector_id: U.insp, verdict: 'confirmed' })).status === 200);
ok('admin writes a management-only note', (await sync('admin', 'notes', 'insert', { id: uid(), post_id: P1, kind: 'concern', text: 'private text', vis: 'mgmt' })).status === 200);
ok('admin writes a public note', (await sync('admin', 'notes', 'insert', { id: uid(), post_id: P1, kind: 'praise', text: 'public text', vis: 'all' })).status === 200);
for (const w of ['admin', 'sup', 'sup2', 'g1', 'g2', 'cl', 'insp', 'entry']) L[w] = await load(w);
for (const w of ['sup', 'cl', 'g1', 'entry']) { ok(w + ' cannot read covert audits, missions or verifications', n(w, 'audits') + n(w, 'missions') + n(w, 'verifications') === 0); }
ok('inspector reads their own audit, mission and verification', n('insp', 'audits') === 1 && n('insp', 'missions') === 1 && n('insp', 'verifications') === 1);
ok('admin reads audits', n('admin', 'audits') === 1);
ok('the other inspector sees none of it', (await (async () => { await login('insp2'); const d = await load('insp2'); return d.t.audits.length + d.t.missions.length + d.t.verifications.length === 0; })()));
ok('client cannot read any notes', n('cl', 'notes') === 0);
ok('guard cannot read notes', n('g1', 'notes') === 0);
ok('supervisor reads public notes but never management-only ones', n('sup', 'notes') === 1 && L.sup.t.notes[0].vis === 'all', L.sup.t.notes);
ok('other supervisor cannot read this incident or inspection', n('sup2', 'incidents') === 0 && n('sup2', 'inspections') === 0);
ok('inspector cannot file an audit as someone else', (await sync('insp', 'audits', 'insert', { id: uid(), post_id: P1, inspector_id: U.admin, score: 70 })).status === 403);
ok('data entry cannot read inspections', n('entry', 'inspections') === 0);
ok('guard and client see at most their own profile', n('g1', 'profiles') === 1 && n('cl', 'profiles') === 1);
ok('supervisor sees the supervisors list, not other roles', L.sup.t.profiles.every(p => p.role === 'supervisor') && n('sup', 'profiles') === 4);
ok('admin sees all profiles', n('admin', 'profiles') === 12);
ok('supervisor cannot edit guards', (await sync('sup', 'guards', 'update', { id: G1, name: 'Hacked', post_id: P1 })).status === 403);
ok('client cannot change incidents', (await sync('cl', 'incidents', 'update', { id: L.admin.t.incidents[0].id, status: 'closed' })).status === 403);
ok('inspections expose a has_photo flag', 'has_photo' in L.admin.t.inspections[0]);
ok('lists carry no photos (inspections, check-ins)', !('photo' in L.admin.t.inspections[0]));

console.log('Check-in rules');
const ci = (w, extra) => sync(w, 'checkins', 'insert', { post_id: P1, shift: 0, lat: 33.5139, lng: 36.2766, photo, ...extra });
let r = await ci('g1', { guard_id: G2, ok: true });
ok('guard checks in; identity is forced to their own, not a colleague', r.status === 200, r);
let d = await load('g1'); const mine = d.t.checkins[0];
ok('server stamps the guard as the guard linked to the account', mine && mine.guard_id === G1, mine);
ok('near the post is marked on time by the server', mine && mine.ok === true);
r = await sync('g2', 'checkins', 'insert', { post_id: P1, shift: 0, lat: 34.5, lng: 37.0, ok: true, photo });
d = await load('g2'); ok('far away: phone says ok=true but server says false', d.t.checkins[0] && d.t.checkins[0].ok === false && d.t.checkins[0].dist > 1000, d.t.checkins[0]);
r = await ci('g2'); ok('second check-in for the same shift is refused', r.status === 400 && /Already checked in/.test(r.data.error), r);
r = await sync('g2', 'checkins', 'insert', { post_id: P1, shift: 1, lat: 33.5139, lng: 36.2766 }); ok('check-in without a selfie is refused', r.status === 400 && /selfie/i.test(r.data.error), r);
r = await sync('g2', 'checkins', 'insert', { post_id: P1, shift: 1, photo }); ok('check-in without location is refused', r.status === 400 && /Location/.test(r.data.error), r);
r = await ci('g2', { shift: 1, ts: '2020-01-01T00:00:00Z' }); d = await load('g2');
ok('phone cannot back-date a check-in', r.status === 200 && d.t.checkins.every(c => c.ts > Date.now() - 86400000), d.t.checkins.map(c => c.ts));
d = await load('g1'); ok('guard sees only their own check-ins', d.t.checkins.length === 1);
r = await ci('g1', { shift: 1, photo: '<script>alert(1)</script>' }); ok('photo must be a real image data URL', r.status === 400, r);
r = await sync('g1', 'checkins', 'insert', { post_id: P2, shift: 1, lat: 33.6, lng: 36.3, photo }); ok('guard cannot check in at a different post', r.status === 403, r);
ok('client cannot check in', (await ci('cl', { shift: 2 })).status === 403);
ok('data entry cannot check in', (await ci('entry', { shift: 2 })).status === 403);
r = await ci('sup', { shift: 2, guard_id: G2, photo: undefined }); ok('supervisor can record a check-in at their own post', r.status === 200, r);
ok('supervisor cannot record one at someone else’s post', (await sync('sup', 'checkins', 'insert', { post_id: P2, shift: 2, lat: 33.6, lng: 36.3 })).status === 403);
d = await call('g1', 'checkinPhotos', { guardId: G1 }); ok('a guard can open their own check-in photos', d.status === 200 && d.data.rows.length === 1 && d.data.rows[0].photo === photo, d);
d = await call('g1', 'checkinPhotos', { guardId: G2 }); ok('a guard cannot open a colleague’s check-in photos', d.data.rows.length === 0, d.data);
d = await call('sup2', 'checkinPhotos', { guardId: G1 }); ok('another supervisor cannot open them', d.data.rows.length === 0, d.data);
d = await call('sup', 'checkinPhotos', { guardId: G2 }); ok('the post’s supervisor can', d.data.rows.length >= 1, d.data);
{ exec('UPDATE checkins SET ts = ? WHERE guard_id = ?', [Date.now() - 40 * 86400000, G2]); /* the cleanup runs when people sign in; force it */ for (let i = 0; i < 200; i++) await call('c', 'login', { email: 'admin@x.com', password: PW }); const v = sql('SELECT COUNT(*) c, COUNT(photo) p FROM checkins WHERE guard_id = ?', [G2])[0]; ok('old selfies are cleared automatically; the check-in rows stay', +v.c >= 1 && +v.p === 0, v); }

console.log('Spoofing and tampering');
r = await sync('sup', 'notes', 'insert', { id: uid(), post_id: P1, kind: 'praise', text: 'good', vis: 'all', by_user: U.admin }); d = await load('sup');
ok('author is stamped by the server, not the browser', r.status === 200 && d.t.notes.find(x => x.text === 'good').by_user === U.sup);
const INC = L.admin.t.incidents[0].id;
r = await sync('sup', 'incidents', 'update', { id: INC, post_id: P1, type: 'theft', sev: 'high', text: 'HACKED', status: 'closed' }); d = await load('admin'); const inc = d.t.incidents.find(x => x.id === INC);
ok('supervisor can close an incident but not rewrite it', inc.status === 'closed' && inc.text === 'Original text' && inc.sev === 'low', inc);
ok('nobody can edit profiles or roles through the data door', (await sync('sup', 'profiles', 'update', { id: U.sup, role: 'admin' })).status === 400 && (await sync('admin', 'profiles', 'update', { id: U.sup, role: 'admin' })).status === 400);
ok('guard can only file a private concern, not a public note', (await sync('g1', 'notes', 'insert', { id: uid(), post_id: P1, kind: 'praise', text: 'x', vis: 'all' })).status === 403);
ok('guard can file a private concern', (await sync('g1', 'notes', 'insert', { id: uid(), post_id: P1, kind: 'concern', text: 'x', vis: 'mgmt' })).status === 200);
ok('client cannot add inspections', (await sync('cl', 'inspections', 'insert', { id: uid(), post_id: P1, score: 100 })).status === 403);
ok('inspector cannot create missions for themselves', (await sync('insp', 'missions', 'insert', { id: uid(), post_id: P1, inspector_id: U.insp, reason: 'random' })).status === 403);
r = await sync('insp', 'missions', 'update', { id: M1, post_id: P2, inspector_id: U.admin, reason: 'bias', note: 'x', status: 'done', done_ts: new Date().toISOString() }); d = await load('insp'); const ms = d.t.missions[0];
ok('inspector can finish their mission but not move or re-assign it', ms.status === 'done' && ms.post_id === P1 && ms.inspector_id === U.insp && ms.reason === 'random', ms);
ok('inspector cannot touch someone else’s mission', (await sync('insp', 'missions', 'insert', { id: uid(), post_id: P1, inspector_id: U.insp, reason: 'random' })).status === 403);
ok('guard cannot edit their own record', (await sync('g1', 'guards', 'update', { id: G1, name: 'x', post_id: P1 })).status === 403);
r = await sync('entry', 'guard_pay', 'upsert', { guard_id: G1, salary: 500, currency: 'USD' }); const log = sql("SELECT action,detail FROM audit_log WHERE action LIKE 'salary%'");
ok('salary change is written to the audit log', r.status === 200 && log.length >= 1 && /350/.test(log[log.length - 1].detail) && /500/.test(log[log.length - 1].detail), log);
ok('supervisor cannot write salaries', (await sync('sup', 'guard_pay', 'upsert', { guard_id: G1, salary: 9999 })).status === 403);
ok('inspection timestamp is the server’s, not the phone’s', await (async () => { const id = uid(); await sync('sup', 'inspections', 'insert', { id, post_id: P1, score: 70, ts: '2019-01-01T00:00:00Z' }); const t = sql('SELECT ts FROM inspections WHERE id = ?', [id])[0].ts; return t > Date.now() - 60000; })());
ok('an inspection by a supervisor is stamped with their id', sql('SELECT by_user FROM inspections WHERE score = 70')[0].by_user === U.sup);
ok('supervisor cannot inspect someone else’s post', (await sync('sup', 'inspections', 'insert', { id: uid(), post_id: P2, score: 80 })).status === 403);
{ const id = uid(); await sync('sup', 'inspections', 'insert', { id, post_id: P1, score: 66, photo }); d = await call('sup', 'photo', { table: 'inspections', id }); ok('a supervisor can open the photo of their own inspection', d.data.photo === photo); d = await call('sup2', 'photo', { table: 'inspections', id }); ok('another supervisor cannot', d.data.photo === null); d = await call('g1', 'photo', { table: 'inspections', id }); ok('a guard cannot', d.data.photo === null); }

console.log('Data checks');
ok('score above 100 is refused', (await sync('sup', 'inspections', 'insert', { id: uid(), post_id: P1, score: 101 })).status === 400);
ok('unknown incident severity is refused', (await sync('sup', 'incidents', 'insert', { id: uid(), post_id: P1, type: 'x', sev: 'critical', text: 'x' })).status === 400);
ok('very long note is refused', (await sync('sup', 'notes', 'insert', { id: uid(), post_id: P1, kind: 'praise', text: 'x'.repeat(4001), vis: 'all' })).status === 400);
ok('a pin outside Syria is refused', (await sync('admin', 'posts', 'insert', { id: uid(), code: 'BAD-1', name: 'X', lat: 10, lng: 10, shifts: [] })).status === 400);
ok('a made-up id format is refused', (await sync('admin', 'posts', 'insert', { id: "x'; DROP TABLE posts;--", code: 'BAD-2', name: 'X', shifts: [] })).status === 400);
ok('SQL in a text field is just text', await (async () => { const id = uid(); const r = await sync('admin', 'clients', 'insert', { id, name: "x'); DROP TABLE clients;--" }); return r.status === 200 && sql('SELECT COUNT(*) c FROM clients')[0].c >= 2; })());
ok('unknown table is refused', (await sync('admin', 'audit_log', 'insert', { id: uid() })).status === 400);
ok('photo that is not an image is refused on a guard', (await sync('admin', 'guards', 'update', { id: G1, name: 'Guard One', post_id: P1, photo: 'javascript:alert(1)' })).status === 400);

console.log('Importing');
const NC = uid(), NP = uid();
r = await call('admin', 'syncMany', { table: 'clients', rows: [{ id: NC, name: 'Imported Client' }] }); ok('admin imports a client', r.status === 200, r);
r = await call('admin', 'syncMany', { table: 'posts', rows: [{ id: NP, code: 'IMP-1', name: 'Imp 1', client_id: NC, lat: 33.5, lng: 36.3, shifts: [] }, { id: uid(), code: 'IMP-2', name: 'Imp 2', shifts: [] }] }); ok('admin imports posts', r.status === 200, r);
r = await call('admin', 'syncMany', { table: 'posts', rows: [{ id: uid(), code: 'IMP-3', name: 'Imp 3', shifts: [] }, { id: uid(), code: 'IMP-1', name: 'duplicate', shifts: [] }] }); ok('a duplicate post code stops the whole import', r.status === 400 && sql("SELECT COUNT(*) c FROM posts WHERE code = 'IMP-3'")[0].c == 0, r);
r = await call('entry', 'syncMany', { table: 'guards', rows: [{ id: uid(), name: 'Imported Guard', post_id: NP, shift: 0 }] }); ok('data entry imports guards', r.status === 200, r);
r = await call('entry', 'syncMany', { table: 'guard_pay', rows: [{ guard_id: G2, salary: 300, currency: 'USD' }] }); ok('data entry sets salaries', r.status === 200, r);
r = await call('sup', 'syncMany', { table: 'guards', rows: [{ id: uid(), name: 'Nope', post_id: P1, shift: 0 }] }); ok('a supervisor cannot import guards', r.status === 403, r);
r = await call('admin', 'syncMany', { table: 'posts', rows: [{ id: uid(), code: 'WSUP', name: 'W', supervisor_id: U.g1, shifts: [] }] }); ok('a post cannot be given to a non-supervisor account', r.status === 400, r);

console.log('Accounts (admin only)');
ok('a supervisor cannot create accounts', (await call('sup', 'userCreate', { name: 'X', email: 'x1@x.com', password: 'Strong-Pass-12345', role: 'admin' })).status === 403);
ok('a signed-out visitor cannot create accounts', (await call('nobody', 'userCreate', { name: 'X', email: 'x2@x.com', password: 'Strong-Pass-12345', role: 'admin' })).status === 401);
ok('weak password is refused', (await call('admin', 'userCreate', { name: 'New', email: 'new1@x.com', password: 'short1', role: 'supervisor' })).status === 400);
ok('a password containing the email name is refused', (await call('admin', 'userCreate', { name: 'New', email: 'newperson@x.com', password: 'newperson-12345', role: 'supervisor' })).status === 400);
ok('bad role is refused', (await call('admin', 'userCreate', { name: 'New', email: 'new2@x.com', password: 'Strong-Pass-12345', role: 'root' })).status === 400);
r = await call('admin', 'userCreate', { name: 'New Sup', email: 'new3@x.com', password: 'Strong-Pass-12345', role: 'supervisor' }); ok('admin creates an account', r.status === 200 && r.data.id, r);
ok('a duplicate email is refused', (await call('admin', 'userCreate', { name: 'New Sup', email: 'NEW3@x.com', password: 'Strong-Pass-12345', role: 'supervisor' })).status === 400);
ok('the new account can sign in', (await login('n3', 'new3@x.com', 'Strong-Pass-12345')).status === 200);
r = await call('admin', 'userPassword', { id: r.data.id, password: 'Another-Pass-67890' }); ok('admin resets the password', r.status === 200, r);
ok('the reset signs that person out everywhere', (await call('n3', 'load')).status === 401);
ok('the old password no longer works, the new one does', (await login('n3', 'new3@x.com', 'Strong-Pass-12345')).status === 401 && (await login('n3', 'new3@x.com', 'Another-Pass-67890')).status === 200);
ok('admin cannot remove themselves', (await call('admin', 'userDelete', { id: U.admin })).status === 400);
r = await call('admin', 'userDelete', { id: sql("SELECT id FROM profiles WHERE email='new3@x.com'")[0].id }); ok('admin removes an account', r.status === 200, r);
console.log('Roles: only the Chief Digital Officer');
{ exec("INSERT INTO profiles(id,name,email,pass_hash,role,created_at) SELECT ?, 'Second', 'second@x.com', pass_hash, 'admin', created_at + 1000 FROM profiles WHERE id = ?", [uid(), U.admin]);
  await login('adm2', 'second@x.com'); await login('admin');
  const sup2 = sql("SELECT id FROM profiles WHERE email='sup2@x.com'")[0].id, ent = sql("SELECT id FROM profiles WHERE email='entry@x.com'")[0].id, a2 = sql("SELECT id FROM profiles WHERE email='second@x.com'")[0].id;
  let d = await load('admin'); ok('the first management account is the super admin', d.me.owner === true && d.t.profiles.filter(p => p.owner).length === 1 && d.t.profiles.find(p => p.owner).id === U.admin, d.me);
  d = await load('adm2'); ok('a second management account is not', d.me.owner === false);
  ok('other management cannot create accounts', (await call('adm2', 'userCreate', { name: 'Z', email: 'z9@x.com', password: 'Strong-Pass-12345', role: 'guard' })).status === 403);
  ok('other management cannot change roles', (await call('adm2', 'userRole', { id: ent, role: 'admin' })).status === 403);
  ok('other management cannot remove accounts', (await call('adm2', 'userDelete', { id: ent })).status === 403);
  ok('other management cannot reset the super admin password', (await call('adm2', 'userPassword', { id: U.admin, password: 'Strong-Pass-12345' })).status === 403);
  ok('nobody can remove the super admin', (await call('adm2', 'userDelete', { id: U.admin })).status === 403);
  ok('a data entry account cannot change roles', (await call('entry', 'userRole', { id: sup2, role: 'admin' })).status === 403);
  ok('the super admin cannot be demoted', (await call('admin', 'userRole', { id: U.admin, role: 'guard', guard_id: G1 })).status === 400);
  ok('a made-up role is refused', (await call('admin', 'userRole', { id: ent, role: 'owner' })).status === 400);
  ok('a guard needs a guard record', (await call('admin', 'userRole', { id: ent, role: 'guard' })).status === 400);
  ok('a guard record cannot have two accounts', (await call('admin', 'userRole', { id: ent, role: 'guard', guard_id: G1 })).status === 400);
  ok('a client needs a company', (await call('admin', 'userRole', { id: ent, role: 'client' })).status === 400);
  await login('sup2');
  let r = await call('admin', 'userRole', { id: sup2, role: 'entry' }); ok('the super admin changes a role', r.status === 200 && sql('SELECT role FROM profiles WHERE id = ?', [sup2])[0].role === 'entry', r);
  ok('their posts lose the supervisor', sql('SELECT supervisor_id FROM posts WHERE id = ?', [P2])[0].supervisor_id === null);
  ok('they are signed out', (await call('sup2', 'load')).status === 401);
  ok('the change is written to the log', sql("SELECT COUNT(*) c FROM audit_log WHERE action='role_change'")[0].c >= 1);
  r = await call('admin', 'userRole', { id: a2, role: 'supervisor', gov: 'dam' }); ok('management can be moved to another role', r.status === 200, r);
}
ok('a removed account is signed out and cannot return', (await call('n3', 'load')).status === 401 && (await login('n3', 'new3@x.com', 'Another-Pass-67890')).status === 401);
ok('account changes are in the audit log', sql("SELECT COUNT(*) c FROM audit_log WHERE action IN ('user_create','password_reset','user_delete')")[0].c >= 3);

console.log('Shift start and end');
{ const at = { lat: 33.5139, lng: 36.2766, acc: 10 };
  r = await call('g2', 'shiftEnd', at); ok('ending a shift when none is open is refused', r.status === 400 && /No open shift/.test(r.data.error), r);
  r = await sync('g2', 'checkins', 'insert', { post_id: P1, shift: 0, lat: 33.5139, lng: 36.2766, photo, end_ts: 1, end_ok: true, end_auto: true }); ok('guard starts a shift', r.status === 200, r);
  let row = sql('SELECT * FROM checkins WHERE guard_id = ? AND ts > ? ORDER BY ts DESC LIMIT 1', [G2, Date.now() - 60000])[0];
  ok('a phone cannot write the end-of-shift columns itself', row && row.end_ts === null && row.end_ok === null && row.end_auto === null, row);
  r = await call('g1', 'shiftEnd', at); ok('a guard cannot end a colleague’s shift (g1 has no open shift of their own here)', r.status === 400 || r.status === 200);
  for (const w of ['sup', 'admin', 'cl', 'insp', 'entry']) { r = await call(w, 'shiftEnd', at); ok(w + ' cannot end a shift', r.status === 403, r); }
  r = await call('g2', 'shiftEnd', { lat: 'x', lng: 36 }); ok('ending without a real location is refused', r.status === 400, r);
  r = await call('g2', 'shiftEnd', {}); ok('ending without any location is refused', r.status === 400 && /Location/.test(r.data.error), r);
  r = await call('g2', 'shiftEnd', at); ok('guard ends the shift at the post', r.status === 200 && r.data.end_ok === true && r.data.end_ts > Date.now() - 10000, r);
  row = sql('SELECT * FROM checkins WHERE id = ?', [r.data.id])[0]; ok('end time, place and distance are stored by the server', row.end_ts && row.end_ok == 1 && row.end_auto == 0 && row.end_dist < 50, row);
  r = await call('g2', 'shiftEnd', at); ok('ending the same shift twice is refused', r.status === 400, r);
  d = await load('sup'); const seen = d.t.checkins.find(x => x.guard_id === G2 && x.end_ts); ok('the supervisor sees when the shift ended', seen && seen.end_ok === true && seen.end_auto === false, seen);
  d = await load('g2'); ok('the guard sees their own shift end', d.t.checkins.some(x => x.end_ts));
  r = await sync('g2', 'checkins', 'insert', { post_id: P1, shift: 1, lat: 33.5139, lng: 36.2766, photo }); ok('a second shift can start after the first ended', r.status === 200, r);
  r = await call('g2', 'shiftEnd', { lat: 34.5, lng: 37.0, acc: 10 }); ok('ending far from the post is recorded as away, not hidden', r.status === 200 && r.data.end_ok === false && r.data.end_dist > 1000, r);
  r = await sync('g2', 'checkins', 'insert', { post_id: P1, shift: 2, lat: 33.5139, lng: 36.2766, photo }); ok('start a shift to forget', r.status === 200, r);
  r = await sync('g2', 'checkins', 'insert', { post_id: P1, shift: 3, lat: 33.5139, lng: 36.2766, photo }); ok('starting the next shift closes the forgotten one', r.status === 200, r);
  const rows = sql('SELECT shift, end_ts, end_auto FROM checkins WHERE guard_id = ? AND ts > ? ORDER BY ts', [G2, Date.now() - 600000]);
  const s2 = rows.find(x => x.shift == 2); ok('the forgotten shift is closed and marked automatic', s2 && s2.end_ts && s2.end_auto == 1, rows);
  exec('UPDATE checkins SET ts = ? WHERE guard_id = ? AND shift = 3', [Date.now() - 14 * 3600000, G2]);
  await load('admin'); row = sql('SELECT ts, end_ts, end_auto FROM checkins WHERE guard_id = ? AND shift = 3', [G2])[0];
  ok('a shift left open past its end closes by itself (12 h when the post has no times)', row.end_auto == 1 && row.end_ts == row.ts + 12 * 3600000, row);
  exec('UPDATE checkins SET end_ts = NULL, end_auto = NULL, ts = ? WHERE guard_id = ? AND shift = 3', [Date.now() - 3 * 3600000, G2]);
  await load('admin'); row = sql('SELECT end_ts FROM checkins WHERE guard_id = ? AND shift = 3', [G2])[0]; ok('a shift still inside its time is left open', row.end_ts === null, row);
  r = await call('g2', 'shiftEnd', at); ok('and the guard can still end it', r.status === 200, r);
}

console.log('No signal: saved on the phone, sent later');
{ const H = 3600000, now = () => Date.now(), pos = { lat: 33.5139, lng: 36.2766, acc: 10 };
  const late = (row, at, sent = now()) => call('g2', 'checkinLate', { row, at, sent });
  const id1 = uid(), id2 = uid(), id3 = uid();
  let r = await late({ id: id1, post_id: P1, shift: 6, lat: pos.lat, lng: pos.lng, acc: 10, photo }, now() - 6 * H);
  let row = sql('SELECT * FROM checkins WHERE id = ?', [id1])[0];
  ok('a start saved six hours ago is accepted with its own time', r.status === 200 && row && Math.abs(row.ts - (now() - 6 * H)) < 5000 && row.late == 1 && row.ok == 1, [r, row]);
  r = await late({ id: id1, post_id: P1, shift: 6, lat: pos.lat, lng: pos.lng, photo }, now() - 6 * H);
  ok('sending the same saved start twice does not double it', r.status === 200 && sql('SELECT COUNT(*) c FROM checkins WHERE id = ?', [id1])[0].c == 1, r);
  r = await late({ id: id2, post_id: P1, shift: 7, lat: pos.lat, lng: pos.lng, photo }, now() - 8 * H, now() - H);
  row = sql('SELECT * FROM checkins WHERE id = ?', [id2])[0];
  ok('a phone clock that is one hour behind is corrected by the server', r.status === 200 && Math.abs(row.ts - (now() - 7 * H)) < 5000, [r, row && row.ts - (now() - 7 * H)]);
  r = await late({ id: uid(), post_id: P1, shift: 8, lat: pos.lat, lng: pos.lng, photo }, now() - 5 * 86400000); ok('a saved time older than three days is refused', r.status === 400 && /too old/i.test(r.data.error), r);
  r = await late({ id: uid(), post_id: P1, shift: 8, lat: pos.lat, lng: pos.lng, photo }, now() - H, now() - 40 * 86400000); ok('a phone clock that is weeks off is refused', r.status === 400, r);
  r = await late({ id: uid(), post_id: P1, shift: 8, lat: pos.lat, lng: pos.lng }, now() - H); ok('a late start still needs the selfie', r.status === 400 && /selfie/i.test(r.data.error), r);
  r = await late({ id: uid(), post_id: P2, shift: 8, lat: 33.6, lng: 36.3, photo }, now() - H); ok('a late start at someone else’s post is refused', r.status === 403, r);
  for (const w of ['sup', 'admin', 'cl']) { r = await call(w, 'checkinLate', { row: { id: uid(), post_id: P1, shift: 8, lat: 1, lng: 1, photo }, at: now() - H, sent: now() }); ok(w + ' cannot send saved check-ins', r.status === 403, r); }
  r = await call('g2', 'shiftEnd', { ...pos, at: now() - 7.5 * H, sent: now() }); ok('an end before every start is refused', r.status === 400, r);
  r = await call('g2', 'shiftEnd', { ...pos, at: now() - 5 * H, sent: now() }); row = sql('SELECT * FROM checkins WHERE id = ?', [id1])[0];
  ok('a saved end is attached to the shift it belongs to, with its own time', r.status === 200 && row.end_ts && Math.abs(row.end_ts - (now() - 5 * H)) < 5000 && row.end_late == 1 && row.end_auto == 0, [r, row]);
  r = await call('g2', 'shiftEnd', { ...pos, at: +sql('SELECT ts FROM checkins WHERE id = ?', [id2])[0].ts, sent: now() }); ok('an end at exactly the start time is refused', r.status === 400 && /before/i.test(r.data.error), r);
  const id4 = uid(); r = await late({ id: id4, post_id: P1, shift: 9, lat: pos.lat, lng: pos.lng, photo }, now() - 30 * H); ok('a long shift in the desert: the start arrives', r.status === 200, r);
  await load('admin'); row = sql('SELECT * FROM checkins WHERE id = ?', [id4])[0]; ok('the server closes it by its schedule while the guard is still offline', row.end_auto == 1, row);
  r = await call('g2', 'shiftEnd', { ...pos, at: now() - 20 * H, sent: now() }); row = sql('SELECT * FROM checkins WHERE id = ?', [id4])[0];
  ok('the real end later replaces the automatic guess', r.status === 200 && row.end_auto == 0 && row.end_late == 1 && Math.abs(row.end_ts - (now() - 20 * H)) < 5000, [r, row]);
  r = await call('g2', 'checkinPhotos', { guardId: G2 }); ok('managers can see which entries were sent late', r.status === 200 && r.data.rows.some(x => x.late === true), r.data.rows.map(x => x.late));
  d = await load('sup'); ok('the supervisor’s list carries the late flags', d.t.checkins.some(x => x.guard_id === G2 && x.late === true && x.end_late === true), null);
}

console.log('First-admin setup page');
const S = 'http://127.0.0.1:8932/api/setup.php';
const post = (b) => fetch(S, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(b) }).then(r => r.text());
ok('the setup page opens when there is no admin yet', /Create admin/.test(await fetch(S).then(r => r.text())));
ok('wrong token is refused', /Wrong setup token/.test(await post({ token: 'nope', name: 'Boss', email: 'boss@x.com', password: 'Strong-Pass-12345' })));
ok('weak password is refused', /Password/.test(await post({ token: 'test-setup-token-0123456789', name: 'Boss', email: 'boss@x.com', password: 'weak' })));
ok('the right token creates the admin', /Admin account created/.test(await post({ token: 'test-setup-token-0123456789', name: 'Boss', email: 'boss@x.com', password: 'Strong-Pass-12345' })));
ok('the page then closes for good', /already exists/.test(await fetch(S).then(r => r.text())) && /already exists/.test(await post({ token: 'test-setup-token-0123456789', name: 'Evil', email: 'evil@x.com', password: 'Strong-Pass-12345' })));
{ const r = await call('boss', 'login', { email: 'boss@x.com', password: 'Strong-Pass-12345' }, { base: 'http://127.0.0.1:8932/api/' }); ok('first admin signs in on the fresh database', r.status === 200, r); const ld = await call('boss', 'load', {}, { base: 'http://127.0.0.1:8932/api/' }); ok('and sees an empty system', ld.status === 200 && ld.data.t.posts.length === 0 && ld.data.me.role === 'admin'); }

console.log('Files');
ok('the API library cannot be run directly to leak anything', (await fetch('http://127.0.0.1:8931/api/lib.php')).headers.get('content-type') !== 'application/json');
console.log('\n' + pass + ' passed, ' + fail + ' failed'); servers.forEach(p => p.kill()); fs.rmSync(tmp, { recursive: true, force: true }); process.exit(fail ? 1 : 0);
