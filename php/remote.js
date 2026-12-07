/* Shared database + logins through the company's own PHP + MySQL server (api/). Only active when config.js has an api path. */
(function () {
  const C = window.GP_CONFIG || {};
  if (!C.api) return;
  const ms = v => (v ? new Date(v).getTime() : null), iso = v => new Date(v).toISOString();
  const M = {
    posts: { toApp: r => ({ id: r.id, code: r.code, name: r.name, client: r.client_id, gov: r.gov || '', lat: r.lat, lng: r.lng, shifts: r.shifts || [], sup: r.supervisor_id, contractEnd: r.contract_end, note: r.note }),
      toDb: p => ({ id: p.id, code: p.code, name: p.name, client_id: p.client || null, gov: p.gov || null, lat: p.lat, lng: p.lng, shifts: p.shifts, supervisor_id: p.sup || null, contract_end: p.contractEnd || null, note: p.note || null }) },
    clients: { toApp: r => ({ id: r.id, name: r.name }), toDb: c => ({ id: c.id, name: c.name }) },
    guards: { toApp: r => ({ id: r.id, name: r.name, phone: r.phone, postId: r.post_id, shift: r.shift, trained: r.trained, licensed: r.licensed, photo: r.photo || undefined, phone2: r.phone2 || '', area: r.area || '', start: r.start_date || '', status: r.status || 'active', trainedOn: r.trained_on || '', licensedOn: r.licensed_on || '', skills: r.skills || '', emName: r.em_name || '', emRel: r.em_rel || '', emPhone: r.em_phone || '' }),
      toDb: g => ({ id: g.id, name: g.name, phone: g.phone || null, post_id: g.postId, shift: g.shift, trained: !!g.trained, licensed: !!g.licensed, photo: g.photo || null, phone2: g.phone2 || null, area: g.area || null, start_date: g.start || null, status: g.status || 'active', trained_on: g.trainedOn || null, licensed_on: g.licensedOn || null, skills: g.skills || null, em_name: g.emName || null, em_rel: g.emRel || null, em_phone: g.emPhone || null }) },
    inspections: { toApp: r => ({ id: r.id, postId: r.post_id, ts: ms(r.ts), items: r.items, score: r.score, note: r.note || '', photo: r.photo || undefined, hasPhoto: !!r.has_photo, by: r.by_user }),
      toDb: i => ({ id: i.id, post_id: i.postId, ts: iso(i.ts), items: i.items, score: i.score, note: i.note || null, photo: i.photo || null, by_user: i.by || null }) },
    checkins: { toApp: r => ({ id: r.id, postId: r.post_id, guardId: r.guard_id, shift: r.shift, ts: ms(r.ts), lat: r.lat, lng: r.lng, ok: r.ok, dist: r.dist == null ? null : Math.round(r.dist), endTs: r.end_ts ? +r.end_ts : null, endOk: r.end_ts ? !!r.end_ok : null, endDist: r.end_dist == null ? null : Math.round(r.end_dist), endAuto: !!r.end_auto, late: !!r.late, endLate: !!r.end_late }),
      toDb: c => ({ post_id: c.postId, guard_id: c.guardId || null, shift: c.shift, lat: c.lat, lng: c.lng, acc: c.acc == null ? null : c.acc, photo: c.photo || null }) },
    incidents: { toApp: r => ({ id: r.id, postId: r.post_id, ts: ms(r.ts), type: r.type, sev: r.sev, text: r.text, status: r.status, by: r.by_user }),
      toDb: i => ({ id: i.id, post_id: i.postId, ts: iso(i.ts), type: i.type, sev: i.sev, text: i.text, status: i.status, by_user: i.by || null }) },
    notes: { toApp: r => ({ id: r.id, postId: r.post_id, guardId: r.guard_id, ts: ms(r.ts), kind: r.kind, text: r.text, vis: r.vis, by: r.by_user }),
      toDb: n => ({ id: n.id, post_id: n.postId, guard_id: n.guardId || null, ts: iso(n.ts), kind: n.kind, text: n.text, vis: n.vis, by_user: n.by || null }) },
    missions: { toApp: r => ({ id: r.id, postId: r.post_id, inspector: r.inspector_id, reason: r.reason, note: r.note || '', status: r.status, due: r.due, ts: ms(r.ts), doneTs: ms(r.done_ts) }),
      toDb: m => ({ id: m.id, post_id: m.postId, inspector_id: m.inspector, reason: m.reason, note: m.note || null, status: m.status, due: m.due || null, ts: iso(m.ts), done_ts: m.doneTs ? iso(m.doneTs) : null }) },
    verifications: { toApp: r => ({ id: r.id, kind: r.kind, refId: r.ref_id, postId: r.post_id, inspector: r.inspector_id, ts: ms(r.ts), verdict: r.verdict, note: r.note || '', photo: r.photo || undefined }),
      toDb: v => ({ id: v.id, kind: v.kind || 'incident', ref_id: v.refId || null, post_id: v.postId, inspector_id: v.inspector, ts: iso(v.ts), verdict: v.verdict, note: v.note || null, photo: v.photo || null }) },
    audits: { toApp: r => ({ id: r.id, postId: r.post_id, missionId: r.mission_id, inspector: r.inspector_id, ts: ms(r.ts), items: r.items, score: r.score, fairness: r.fairness, verdict: r.verdict || null, headcount: r.headcount, note: r.note || '', photo: r.photo || undefined }),
      toDb: a => ({ id: a.id, post_id: a.postId, mission_id: a.missionId || null, inspector_id: a.inspector, ts: iso(a.ts), items: a.items, score: a.score, fairness: a.fairness, verdict: a.verdict || null, headcount: a.headcount == null ? null : a.headcount, note: a.note || null, photo: a.photo || null }) },
    guard_pay: { toDb: p => ({ guard_id: p.id, salary: p.salary, currency: p.cur || 'USD' }) },
  };
  const R = { lastError: '' };
  let outCb = null;
  /* every request goes to one PHP door; the session lives in an HttpOnly cookie that scripts cannot read */
  async function call(action, payload) {
    let r; const ac = new AbortController(), tm = setTimeout(() => ac.abort(), action === 'load' && !ls.get(CK) ? 60000 : 20000);   // no signal can hang a request; the full load gets longer unless a guard has a saved copy to fall back on
    try { r = await fetch(C.api + '?a=' + action, { method: 'POST', credentials: 'same-origin', signal: ac.signal, headers: { 'Content-Type': 'application/json', 'X-GP': '1' }, body: JSON.stringify(payload || {}) }); }
    catch (e) { clearTimeout(tm); R.down = true; return { status: 0, data: { error: 'No connection' } }; }
    clearTimeout(tm); R.down = false;
    const data = await r.json().catch(() => ({}));
    if (r.status === 401 && data.error === 'session' && outCb) outCb();
    return { status: r.status, data };
  }
  /* ---- no signal (a guard at a post in the desert) ----
     A guard's start/end is saved on the phone with its GPS (and selfie) and sent when signal returns. The server marks it "sent late".
     The guard's own data from the last sign-in is kept so the app still opens with no signal. Signing out erases that copy but never the unsent entries. */
  const ls = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }, del: k => { try { localStorage.removeItem(k); } catch (e) { } } };
  const QK = 'gp.q.', CK = 'gp.cache';
  const qGet = () => { try { const a = JSON.parse(ls.get(QK + (R.meId || ls.get('gp.me') || '')) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } };
  const qSet = a => ls.set(QK + (R.meId || ls.get('gp.me') || ''), JSON.stringify(a));
  R.down = false; R.offline = () => navigator.onLine === false || R.down;
  R.pending = () => qGet().length;
  R.queueStart = row => { const a = qGet(); if (a.length >= 30) return false; a.push({ k: 's', at: Date.now(), row }); return qSet(a); };
  R.queueEnd = (pos, local) => { const a = qGet(); if (a.length >= 30) return false; a.push({ k: 'e', at: Date.now(), pos, local }); return qSet(a); };
  let flushing = false;
  R.flush = async () => {
    if (flushing || !R.meId || !qGet().length) return; flushing = true; let sent = 0, dropped = 0;
    try {
      for (;;) {
        const a = qGet(); if (!a.length) break; const it = a[0];
        const r = it.k === 's' ? await call('checkinLate', { row: { id: it.row.id, ...M.checkins.toDb(it.row) }, at: it.at, sent: Date.now() })
          : await call('shiftEnd', { lat: it.pos.lat, lng: it.pos.lng, acc: it.pos.acc == null ? null : it.pos.acc, at: it.at, sent: Date.now() });
        if (r.status === 0 || r.status === 401 || r.status >= 500) break;       // still no signal, or signed out: keep everything and try again later
        a.shift(); qSet(a); if (r.status === 200) sent++; else dropped++;        // a refusal (too old, already done) is final, so the entry is dropped
      }
    } finally { flushing = false; }
    if ((sent || dropped) && R.onFlushed) R.onFlushed({ sent, dropped });
  };
  setInterval(() => { if (R.meId && qGet().length && !flushing) R.flush(); }, 20000);
  window.addEventListener('online', () => { if (R.meId) R.flush(); });
  /* the saved entries show on screen straight away, so the guard sees the shift running even with no signal */
  function overlay(db, me) {
    if (me.role !== 'guard' || !me.guard_id) return;
    qGet().forEach(it => {
      if (it.k === 's') { if (!db.checkins.some(c => c.id === it.row.id)) db.checkins.push({ id: it.row.id, postId: it.row.postId, guardId: me.guard_id, shift: it.row.shift, ts: it.at, lat: it.row.lat, lng: it.row.lng, ok: !!it.row.ok, dist: it.row.dist == null ? null : it.row.dist, endTs: null, endOk: null, endDist: null, endAuto: false, late: true, endLate: false, pending: true }); }
      else { const o = db.checkins.filter(c => c.guardId === me.guard_id && c.ts <= it.at && (!c.endTs || c.endAuto)).sort((x, y) => y.ts - x.ts)[0]; if (o) { o.endTs = it.at; o.endOk = it.local ? !!it.local.ok : null; o.endDist = it.local ? it.local.dist : null; o.endAuto = false; o.endLate = true; o.pending = true; } }
    });
  }
  let first = null;
  R.init = async () => {
    const r = await call('load');        // one request instead of two: the data arrives with the sign-in check
    if (r.status === 200) first = r;
    if (r.status === 200) return { ok: true };
    if (r.status === 0) { try { const c = JSON.parse(ls.get(CK) || 'null'); if (c && c.me && c.me.role === 'guard') { R.meId = c.me.id; return { ok: true, offline: true }; } } catch (e) { } }   // no signal: a guard still gets in with the copy from the last sign-in
    return null;
  };
  R.onSignOut = cb => { outCb = cb; };
  R.signIn = async (email, password) => { const r = await call('login', { email, password }); return r.status === 200 ? null : (r.data.error || 'Sign in failed'); };
  R.signOut = async () => { const cb = outCb; outCb = null; await call('logout'); outCb = cb; ls.del(CK); ls.del('gp.me'); };
  R.load = async () => {
    const r = first || await call('load'); first = null;
    let t, me;
    if (r.status === 0) {                                    // no signal: use the guard's copy from the last sign-in
      let c = null; try { c = JSON.parse(ls.get(CK) || 'null'); } catch (e) { }
      if (!c || !c.me || c.me.role !== 'guard') throw new Error('No connection');
      t = c.t; me = c.me; R.meId = me.id;
    } else {
      if (r.status !== 200) throw new Error(r.data.error || 'Load failed');
      t = r.data.t; me = r.data.me; R.meId = me.id; ls.set('gp.me', me.id);
      if (me.role === 'guard') ls.set(CK, JSON.stringify({ me, t }));
    }
    const profiles = t.profiles;
    const db = { v: 1, sample: false, posts: t.posts.map(M.posts.toApp), guards: t.guards.map(M.guards.toApp), clients: t.clients.map(M.clients.toApp), inspections: t.inspections.map(M.inspections.toApp),
      checkins: t.checkins.map(M.checkins.toApp), incidents: t.incidents.map(M.incidents.toApp), sups: profiles.filter(p => p.role === 'supervisor').map(p => ({ id: p.id, name: p.name, gov: p.gov, phone: p.phone })), profiles,
      notes: t.notes.map(M.notes.toApp), missions: t.missions.map(M.missions.toApp), audits: t.audits.map(M.audits.toApp), verifs: t.verifications.map(M.verifications.toApp), inspectors: profiles.filter(p => p.role === 'inspector').map(p => ({ id: p.id, name: p.name, alias: p.alias || p.name })) };
    if (me.role === 'admin' || me.role === 'entry') { const by = Object.fromEntries((t.guard_pay || []).map(p => [p.guard_id, p])); db.guards.forEach(g => { const p = by[g.id]; if (p) { g.salary = p.salary == null ? null : +p.salary; g.cur = p.currency; } }); }
    overlay(db, me); if (me.role === 'guard' && r.status === 200) setTimeout(R.flush, 0);
    return { db, me };
  };
  /* selfies are not loaded with the list (they are large); fetched only when someone opens a guard */
  /* the guard ends the shift they started; the server finds it, times it and measures the distance */
  R.endShift = async pos => { const r = await call('shiftEnd', { lat: pos.lat, lng: pos.lng, acc: pos.acc == null ? null : pos.acc }); return r.status === 200 ? r.data : { error: r.data.error || 'Request failed' }; };
  R.checkinPhotos = async guardId => { const r = await call('checkinPhotos', { guardId }); return r.status === 200 ? r.data.rows : []; };
  /* one inspection photo, fetched only when someone taps it (the lists carry no photos, so loading stays light) */
  R.photo = async (table, id) => { if (table !== 'inspections') return null; const r = await call('photo', { table, id }); return r.status === 200 ? r.data.photo : null; };
  /* account management (admin only): POST = new account, PUT = change role, PATCH = reset password, DELETE = remove */
  R.api = async (method, body) => {
    const a = { POST: 'userCreate', PATCH: 'userPassword', DELETE: 'userDelete', PUT: 'userRole' }[method];
    const r = await call(a, body); return r.status === 200 ? r.data : { error: r.data.error || 'Request failed' };
  };
  GP.sync = async (table, op, row) => {
    const r = await call('sync', { table, op, row: M[table].toDb(row) });
    if (r.status !== 200) { R.lastError = r.data.error || 'Request failed'; return false; } return true;
  };
  GP.syncMany = async (table, rows) => {
    for (let i = 0; i < rows.length; i += 200) { const r = await call('syncMany', { table, rows: rows.slice(i, i + 200).map(M[table].toDb) }); if (r.status !== 200) { R.lastError = r.data.error || 'Request failed'; return false; } }
    return true;
  };
  GP.remote = R;
})();
