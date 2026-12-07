/* Shared database + logins through Supabase. Only active when config.js has a url and key. */
(function () {
  const C = window.GP_CONFIG || {};
  if (!C.url || !C.anon || !window.supabase) return;
  const sb = window.supabase.createClient(C.url, C.anon, { auth: { persistSession: true, autoRefreshToken: true } });
  const ms = v => (v ? new Date(v).getTime() : null), iso = v => new Date(v).toISOString();
  const M = {
    posts: { toApp: r => ({ id: r.id, code: r.code, name: r.name, client: r.client_id, gov: r.gov || '', lat: r.lat, lng: r.lng, shifts: r.shifts || [], sup: r.supervisor_id, contractEnd: r.contract_end, note: r.note }),
      toDb: p => ({ id: p.id, code: p.code, name: p.name, client_id: p.client || null, gov: p.gov || null, lat: p.lat, lng: p.lng, shifts: p.shifts, supervisor_id: p.sup || null, contract_end: p.contractEnd || null, note: p.note || null }) },
    clients: { toApp: r => ({ id: r.id, name: r.name }), toDb: c => ({ id: c.id, name: c.name }) },
    guards: { toApp: r => ({ id: r.id, name: r.name, phone: r.phone, postId: r.post_id, shift: r.shift, trained: r.trained, licensed: r.licensed, photo: r.photo || undefined, phone2: r.phone2 || '', area: r.area || '', start: r.start_date || '', status: r.status || 'active', trainedOn: r.trained_on || '', licensedOn: r.licensed_on || '', skills: r.skills || '', emName: r.em_name || '', emRel: r.em_rel || '', emPhone: r.em_phone || '' }),
      toDb: g => ({ id: g.id, name: g.name, phone: g.phone || null, post_id: g.postId, shift: g.shift, trained: !!g.trained, licensed: !!g.licensed, photo: g.photo || null, phone2: g.phone2 || null, area: g.area || null, start_date: g.start || null, status: g.status || 'active', trained_on: g.trainedOn || null, licensed_on: g.licensedOn || null, skills: g.skills || null, em_name: g.emName || null, em_rel: g.emRel || null, em_phone: g.emPhone || null }) },
    inspections: { toApp: r => ({ id: r.id, postId: r.post_id, ts: ms(r.ts), items: r.items, score: r.score, note: r.note || '', photo: r.photo || undefined, hasPhoto: !!r.has_photo, by: r.by_user }),
      toDb: i => ({ id: i.id, post_id: i.postId, ts: iso(i.ts), items: i.items, score: i.score, note: i.note || null, photo: i.photo || null, by_user: i.by || null }) },
    checkins: { toApp: r => ({ id: r.id, postId: r.post_id, guardId: r.guard_id, shift: r.shift, ts: ms(r.ts), lat: r.lat, lng: r.lng, ok: r.ok, dist: r.dist == null ? null : Math.round(r.dist) }),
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
  async function all(q) {
    let out = [], from = 0;
    for (;;) { const { data, error } = await q().range(from, from + 999); if (error) throw error; out = out.concat(data); if (data.length < 1000) break; from += 1000; }
    return out;
  }
  R.init = async () => { const { data } = await sb.auth.getSession(); return data.session; };
  R.onSignOut = cb => sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') cb(); });
  R.signIn = async (email, password) => { const { error } = await sb.auth.signInWithPassword({ email, password }); return error ? error.message : null; };
  R.signOut = async () => { await sb.auth.signOut(); };
  R.load = async () => {
    const { data: { user } } = await sb.auth.getUser(); if (!user) throw new Error('No session');
    const { data: me } = await sb.from('profiles').select('*').eq('id', user.id).maybeSingle();
    if (!me) { const e = new Error('no profile'); e.code = 'noprofile'; throw e; }
    const since = iso(Date.now() - 400 * 864e5), recent = iso(Date.now() - 2 * 864e5);
    const [posts, guards, ins, chk, inc, clients, profiles, notes, missions, audits, verifs] = await Promise.all([
      all(() => sb.from('posts').select('*').order('code')), all(() => sb.from(me.role === 'inspector' ? 'guard_lite' : 'guards').select('*').order('id')),
      all(() => sb.from('inspections').select('id,post_id,ts,items,score,note,by_user,has_photo').gte('ts', since).order('ts').order('id')), all(() => sb.from('checkins').select('id,post_id,guard_id,shift,ts,lat,lng,ok,dist').gte('ts', recent).order('ts').order('id')),
      all(() => sb.from('incidents').select('*').order('ts').order('id')), all(() => sb.from('clients').select('*').order('name')), all(() => sb.from('profiles').select('*').order('name')),
      all(() => sb.from('notes').select('*').order('ts').order('id')), all(() => sb.from('missions').select('*').order('ts').order('id')), all(() => sb.from('audits').select('id,post_id,mission_id,inspector_id,ts,items,score,fairness,verdict,headcount,note').order('ts').order('id')), all(() => sb.from('verifications').select('id,kind,ref_id,post_id,inspector_id,ts,verdict,note').order('ts').order('id'))]);
    const db = { v: 1, sample: false, posts: posts.map(M.posts.toApp), guards: guards.map(M.guards.toApp), clients: clients.map(M.clients.toApp), inspections: ins.map(M.inspections.toApp),
      checkins: chk.map(M.checkins.toApp), incidents: inc.map(M.incidents.toApp), sups: profiles.filter(p => p.role === 'supervisor').map(p => ({ id: p.id, name: p.name, gov: p.gov, phone: p.phone })), profiles,
      notes: notes.map(M.notes.toApp), missions: missions.map(M.missions.toApp), audits: audits.map(M.audits.toApp), verifs: verifs.map(M.verifications.toApp), inspectors: profiles.filter(p => p.role === 'inspector').map(p => ({ id: p.id, name: p.name, alias: p.alias || p.name })) };
    if (me.role === 'admin' || me.role === 'entry') { try { const pay = await all(() => sb.from('guard_pay').select('*').order('guard_id')), by = Object.fromEntries(pay.map(p => [p.guard_id, p])); db.guards.forEach(g => { const p = by[g.id]; if (p) { g.salary = p.salary == null ? null : +p.salary; g.cur = p.currency; } }); } catch (e) { /* table not created yet */ } }
    return { db, me };
  };
  /* selfies are not loaded with the list (they are large); fetched only when someone opens a guard */
  R.checkinPhotos = async guardId => { const { data, error } = await sb.from('checkins').select('id,ts,dist,ok,photo').eq('guard_id', guardId).order('ts', { ascending: false }).limit(5); return error ? [] : data.map(x => ({ id: x.id, ts: ms(x.ts), dist: x.dist == null ? null : Math.round(x.dist), ok: x.ok, photo: x.photo })); };
  /* one inspection photo, fetched only when someone taps it (the lists carry no photos, so loading stays light) */
  R.photo = async (table, id) => { if (table !== 'inspections') return null; const { data, error } = await sb.from(table).select('photo').eq('id', id).maybeSingle(); return error || !data ? null : data.photo; };
  R.api = async (method, body) => {
    const { data } = await sb.auth.getSession(); if (!data.session) return { error: 'No session' };
    try { const r = await fetch('/api/users', { method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + data.session.access_token }, body: JSON.stringify(body) }); const j = await r.json().catch(() => ({})); return r.ok ? j : { error: j.error || 'Request failed' }; }
    catch (e) { return { error: 'No connection' }; }
  };
  GP.sync = async (table, op, row) => {
    const body = M[table].toDb(row);
    const r = op === 'upsert' ? await sb.from(table).upsert(body) : op === 'insert' ? await sb.from(table).insert(body) : await sb.from(table).update(body).eq('id', row.id);
    if (r.error) { R.lastError = r.error.message; return false; } return true;
  };
  GP.syncMany = async (table, rows) => {
    for (let i = 0; i < rows.length; i += 200) { const r = await sb.from(table).insert(rows.slice(i, i + 200).map(M[table].toDb)); if (r.error) { R.lastError = r.error.message; return false; } }
    return true;
  };
  GP.remote = R;
})();
