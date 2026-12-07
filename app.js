(function () {
  'use strict';
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  /* only real image data URLs are ever printed into a page (stops a bad database value from becoming script) */
  const safeImg = v => (/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+\/=]+$/.test(v || '') ? v : '');
  const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { } };
  const DAY = GP.DAY, SEV = { ok: 0, warn: 1, bad: 2 }, LV = ['ok', 'warn', 'bad'];
  const GOV = Object.fromEntries(GP.GOVS.map(g => [g.id, g]));
  const ITEMS = ['uniform', 'alert', 'logbook', 'equip', 'site'];
  const INC_TYPES = ['intrusion', 'theft', 'fire', 'equip', 'absent', 'other'];

  let D, IX, ST, ME = null, lang = lsGet('gp.lang') || 'ar';
  const S = { role: { t: 'admin' }, view: 'map', f: { q: '', gov: '', client: '', sup: '', st: '' }, sort: { k: 'status', d: 1 }, lim: 50, ci: { code: '' }, imp: { posts: '', guards: '', upd: '', mode: 'replace' } };

  const t = (k, a) => { const v = (T[lang][k] != null ? T[lang][k] : T.en[k]); return typeof v === 'function' ? v(a) : (v != null ? v : k); };
  const nm = o => !o ? '—' : (o['name_' + lang] || o.name_en || o.name_ar || o.name || '—');
  const gname = id => GOV[id] ? GOV[id][lang] : (id || '—');
  const fmtD = ts => new Date(ts).toLocaleDateString(lang === 'ar' ? 'ar-u-nu-latn' : 'en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  const fmtT = ts => new Date(ts).toLocaleTimeString(lang === 'ar' ? 'ar-u-nu-latn' : 'en-GB', { hour: '2-digit', minute: '2-digit' });
  const hh = n => GP.pad(n) + ':00';
  const cliOf = id => D.clients.find(c => c.id === id);
  /* the incident type "equip" needs its own wording: the plain key names the inspection item */
  const incType = k => t(k === 'equip' ? 'incEquip' : k);
  const supOf = id => D.sups.find(s => s.id === id);
  const postOf = id => IX.pc[id];
  const toast = m => { const e = $('#toast'); e.textContent = m; e.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(() => e.classList.remove('on'), 2200); };

  /* ---------- index and status ---------- */
  function calc() {
    IX = { pc: {}, ins: {}, inc: {}, chk: {}, gd: {}, ck: {} };
    D.posts.forEach(p => IX.pc[p.id] = p);
    D.inspections.forEach(i => (IX.ins[i.postId] ||= []).push(i));
    for (const k in IX.ins) IX.ins[k].sort((a, b) => b.ts - a.ts);
    D.incidents.forEach(i => (IX.inc[i.postId] ||= []).push(i));
    for (const k in IX.inc) IX.inc[k].sort((a, b) => b.ts - a.ts);
    D.guards.forEach(g => (IX.gd[g.postId] ||= []).push(g));
    D.checkins.forEach(c => { if (c.guardId) (IX.ck[c.guardId] ||= []).push(c); });
    const today = GP.dayKey(Date.now());
    D.checkins.forEach(c => { if (GP.dayKey(c.ts) === today) (IX.chk[c.postId] ||= []).push(c); });
    ST = {}; const h = new Date().getHours(), up = (a, b) => SEV[b] > SEV[a] ? b : a;
    D.posts.forEach(p => {
      const last = (IX.ins[p.id] || [])[0], days = last ? Math.floor((Date.now() - last.ts) / DAY) : null;
      const due = p.shifts.map((s, i) => i).filter(i => p.shifts[i].s <= h), chk = IX.chk[p.id] || [];
      const missed = p.lat == null ? 0 : due.filter(i => !chk.some(c => c.shift === i)).length;
      const open = (IX.inc[p.id] || []).filter(x => x.status === 'open');
      const guards = (IX.gd[p.id] || []).length, need = p.shifts.reduce((a, s) => a + s.n, 0);
      const r = []; let lvl = 'ok';
      if (p.lat == null) { r.push('no_pin'); lvl = 'warn'; }
      if (last && last.score < 60) { r.push('low_score'); lvl = 'bad'; } else if (last && last.score < 75) { r.push('mid_score'); lvl = up(lvl, 'warn'); }
      if (!last) { r.push('never_insp'); lvl = up(lvl, 'warn'); } else if (days > 30) { r.push('overdue_insp'); lvl = up(lvl, 'warn'); }
      if (missed) { r.push('missed_checkin'); lvl = 'bad'; }
      if (open.some(x => x.sev === 'high')) { r.push('high_incident'); lvl = 'bad'; } else if (open.length) { r.push('open_incident'); lvl = up(lvl, 'warn'); }
      if (guards < need && !noG()) { r.push('short_staff'); lvl = up(lvl, 'warn'); }
      ST[p.id] = { lvl, r, last, days, missed, due: due.length, open: open.length, guards, need, score: last ? last.score : null, chk };
    });
  }
  const scoped = () => D.posts.filter(p => S.role.t === 'sup' ? p.sup === S.role.id : S.role.t === 'client' ? p.client === S.role.id : true);
  function filtered() {
    const f = S.f, q = f.q.trim().toLowerCase();
    return scoped().filter(p => (!f.gov || p.gov === f.gov) && (!f.client || p.client === f.client) && (!f.sup || p.sup === f.sup) && (!f.st || ST[p.id].lvl === f.st) &&
      (!q || (p.code + ' ' + (p.name_en || '') + ' ' + (p.name_ar || '') + ' ' + (p.name || '')).toLowerCase().includes(q)));
  }
  const bySeverity = (a, b) => SEV[ST[b.id].lvl] - SEV[ST[a.id].lvl] || ST[b.id].r.length - ST[a.id].r.length || (ST[a.id].score ?? 101) - (ST[b.id].score ?? 101);
  const isClient = () => S.role.t === 'client', canEdit = () => S.role.t !== 'client';

  /* ---------- shared bits ---------- */
  const dotChip = lvl => `<span class="chip ${lvl}">${t(lvl)}</span>`;
  const reasons = (id, all) => { const r = ST[id].r, n = all ? r.length : 1; return r.slice(0, n).map(k => `<span class="chip">${esc(t(k))}</span>`).join('') + (r.length > n ? `<span class="chip">${esc(t('tdMoreReasons').replace('{n}', r.length - n))}</span>` : ''); };
  function filtersHtml() {
    const f = S.f, ops = (arr, val) => arr.map(o => `<option value="${esc(o[0])}"${o[0] === val ? ' selected' : ''}>${esc(o[1])}</option>`).join('');
    const sups = D.sups.filter(s => !f.gov || s.gov === f.gov);
    return `<div class="fgrid">
      <input class="full" data-f="q" type="search" value="${esc(f.q)}" placeholder="${esc(t('search'))}" aria-label="${esc(t('search'))}">
      <select data-f="gov" aria-label="${esc(t('gov'))}"><option value="">${esc(t('allGov'))}</option>${ops(GP.GOVS.map(g => [g.id, g[lang]]), f.gov)}</select>
      <select data-f="st" aria-label="${esc(t('status'))}"><option value="">${esc(t('allStatus'))}</option>${ops(LV.map(l => [l, t(l)]), f.st)}</select>
      ${isClient() ? '' : `<select data-f="client" aria-label="${esc(t('cli'))}"><option value="">${esc(t('allClients'))}</option>${ops(D.clients.map(c => [c.id, nm(c)]), f.client)}</select>
      <select data-f="sup" aria-label="${esc(t('sup'))}"><option value="">${esc(t('allSups'))}</option>${ops(sups.map(s => [s.id, nm(s)]), f.sup)}</select>`}
    </div>`;
  }

  /* ---------- map ---------- */
  let map, cluster;
  function initMap() {
    map = L.map('map', { zoomControl: true, worldCopyJump: false }).fitBounds([[32.3, 35.6], [37.3, 42.4]]);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '&copy; OpenStreetMap' }).addTo(map);
    cluster = L.markerClusterGroup({
      maxClusterRadius: 60, showCoverageOnHover: false, spiderfyOnMaxZoom: true, zoomToBoundsOnClick: true,
      iconCreateFunction: c => { let lv = 'ok'; c.getAllChildMarkers().forEach(m => { const v = m.options.lvl; if (v === 'bad') lv = 'bad'; else if (v === 'warn' && lv !== 'bad') lv = 'warn'; }); const n = c.getChildCount(), z = n < 10 ? 30 : n < 100 ? 36 : 42; return L.divIcon({ html: `<b class="cl2 ${lv}" style="width:${z}px;height:${z}px">${n}</b>`, className: 'clw', iconSize: [z, z] }); }
    });
    map.addLayer(cluster);
  }
  const markers = {};
  function refreshMap(fit) {
    const list = filtered().filter(p => p.lat != null);
    cluster.clearLayers();
    const ms = list.map(p => {
      const m = L.marker([p.lat, p.lng], { lvl: ST[p.id].lvl, title: p.code, icon: L.divIcon({ html: `<i class="pin ${ST[p.id].lvl}"></i>`, className: 'clw', iconSize: [16, 16], iconAnchor: [8, 8] }) });
      m.on('click', () => openPost(p.id)); markers[p.id] = m; return m;
    });
    cluster.addLayers(ms);
    if (fit && ms.length) map.fitBounds(cluster.getBounds().pad(.1), { maxZoom: 11 });
  }
  function renderSide() {
    const all = filtered(), nopin = all.filter(p => p.lat == null).length;
    const att = all.filter(p => ST[p.id].lvl !== 'ok').sort(bySeverity);
    $('#side').innerHTML = `${D.posts.length ? '' : `<div class="msg warn">${esc(t('emptyDb'))}</div>`}${filtersHtml()}
      <div class="row mut"><span>${all.length} ${esc(t('shown'))}</span>${nopin ? `<span class="chip warn">${nopin} ${esc(t('nopin'))}</span>` : ''}<span class="sp"></span>
        <span><i class="dot ok"></i>${all.filter(p => ST[p.id].lvl === 'ok').length}</span><span><i class="dot warn"></i>${all.filter(p => ST[p.id].lvl === 'warn').length}</span><span><i class="dot bad"></i>${all.filter(p => ST[p.id].lvl === 'bad').length}</span></div>
      <h2 style="margin:4px 0">${esc(t('attention'))} (${att.length})</h2>
      <div id="attList">${att.length ? att.slice(0, S.lim).map(p => liPost(p)).join('') : `<p class="mut">${esc(t('allClear'))}</p>`}${att.length > S.lim ? `<button class="ghost" data-more>${esc(t('more'))}</button>` : ''}</div>`;
  }
  const liPost = p => `<button class="li" data-open="${p.id}"><b><i class="dot ${ST[p.id].lvl}"></i>${esc(p.code)} · ${esc(nm(p))}</b><small>${esc(gname(p.gov))}${isClient() ? '' : ' · ' + esc(nm(cliOf(p.client)))}</small><span class="chips" style="margin-top:4px">${reasons(p.id)}</span></button>`;

  /* ---------- post drawer ---------- */
  function openPost(id) {
    navPush('p' + id, () => openPost(id));
    const p = postOf(id); if (!p) return; const s = ST[id];
    const ins = IX.ins[id] || [], inc = IX.inc[id] || [], gd = IX.gd[id] || [];
    const cdays = cleanDays(id), recent = s.score != null && s.days <= 30;
    const quests = [[recent, 'q_insp'], [s.missed === 0, 'q_chk'], [!s.open, 'q_inc'], [noG() || s.guards >= s.need, 'q_staff']];
    const done = quests.filter(q => q[0]).length;
    const sc = s.score == null ? 0 : s.score, R = 38, C = 2 * Math.PI * R;
    const ring = `<svg class="ring" width="96" height="96" viewBox="0 0 96 96" aria-hidden="true"><circle cx="48" cy="48" r="${R}" fill="none" class="rt" stroke-width="9"/><circle cx="48" cy="48" r="${R}" fill="none" class="rf ${s.score == null ? '' : s.score < 60 ? 'bad' : s.score < 75 ? 'warn' : 'ok'}" stroke-width="9" stroke-linecap="round" stroke-dasharray="${(C * sc / 100).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 48 48)"/></svg>`;
    const bars = ins.length ? `<div class="mini">${ins.slice(0, 8).reverse().map(i => `<i style="height:${Math.max(8, i.score)}%" title="${i.score}"></i>`).join('')}</div>` : '';
    const shiftTiles = p.shifts.map((sh, i) => {
      const c = s.chk.find(x => x.shift === i), due = sh.s <= new Date().getHours();
      const k = c ? (c.ok ? 'ok' : 'warn') : due ? 'bad' : '';
      const lbl = c ? `${t(c.ok ? 'ontime' : 'offsite')} ${fmtT(c.ts)}${c.endTs ? ' → ' + fmtT(c.endTs) + (c.endAuto ? ' *' : '') : ''}${c.late || c.endLate ? ' ⏱' : ''}` : due ? t('missed') : t('notDue');
      return `<div class="st ${k}"><b dir="ltr">${hh(sh.s)}–${hh(sh.e)}</b><span>${esc(lbl)}</span></div>`;
    }).join('');
    $('#drawer').hidden = false;
    setDrawer(`<div class="dh"><div><h1>${esc(nm(p))}</h1><div class="mut">${esc(p.code)} · ${esc(gname(p.gov))}${isClient() ? '' : ' · ' + esc(nm(cliOf(p.client)))}</div></div><button class="x" data-close aria-label="${esc(t('close'))}">✕</button></div>
      <div class="hero2">
        <div class="rw">${ring}<b>${s.score == null ? '—' : s.score}</b></div>
        <div class="hi">                    <small>${esc(t('quests'))} ${done}/4${cdays != null ? ` · ${cdays} ${esc(t('cleanStreak'))}` : ''}</small></div>
      </div>
      <div class="quests">${quests.map(q => `<div class="q ${q[0] ? 'y' : ''}"><span>${q[0] ? '✓' : ''}</span>${esc(t(q[1]))}</div>`).join('')}</div>
      <div class="acts">
        ${canEdit() ? `<button data-act="inspect" data-id="${id}">${esc(t('inspect'))}</button>` : `<button data-act="incident" data-id="${id}">${esc(t('report'))}</button>`}
        ${canEdit() ? `<button class="ghost" data-act="incident" data-id="${id}">${esc(t('report'))}</button>` : ''}
        ${p.lat != null ? `<button class="ghost" data-act="zoom" data-id="${id}">${esc(t('zoom'))}</button>` : ''}
        ${canEdit() ? `<button class="ghost" data-act="note" data-id="${id}">${esc(t('addNote'))}</button><button class="ghost" data-act="link" data-id="${id}">${esc(t('link'))}</button>` : ''}</div>
      <div class="sec"><h3>${esc(t('shifts'))}</h3><div class="sts">${shiftTiles}</div></div>
      ${isClient() ? '' : `<div class="sec"><h3>${esc(t('roster'))} · ${gd.length}/${s.need}</h3><div class="ppl">${gd.length ? gd.map(g => `<a class="pp" ${g.phone ? `href="tel:${esc(g.phone)}"` : ''}>${avatar(g, 36)}<span><b>${esc(nm(g))}</b><small>${esc(t('shiftN'))} ${g.shift + 1}${g.phone ? ' · <span dir="ltr">' + esc(g.phone) + '</span>' : ''}</small></span></a>`).join('') : `<span class="mut">${esc(t('noGuard'))}</span>`}</div></div>
      ${supOf(p.sup) ? `<div class="sec"><h3>${esc(t('sup'))}</h3><div class="ppl"><a class="pp" ${supOf(p.sup).phone ? `href="tel:${esc(supOf(p.sup).phone)}"` : ''}>${avatar(supOf(p.sup), 36)}<span><b>${esc(nm(supOf(p.sup)))}</b><small>${supOf(p.sup).phone ? '<span dir="ltr">' + esc(supOf(p.sup).phone) + '</span>' : ''}</small></span></a></div></div>` : ''}`}
      ${p['note_' + lang] || p.note ? `<div class="sec"><h3>${esc(t('instr'))}</h3><div class="instr">${esc(p['note_' + lang] || p.note)}</div></div>` : ''}
      ${notesSec(id)}
      <div class="sec"><h3>${esc(t('history'))}</h3>${bars}${ins.length ? ins.slice(0, 4).map(i => `<div class="hr"><span>${fmtD(i.ts)}</span><b>${esc(rating(i.score))}</b>${i.note ? `<span class="mut">${esc(i.note)}</span>` : ''}${safeImg(i.photo) ? `<button type="button" class="sm ghost" data-img="${safeImg(i.photo)}">${esc(t('photo').split(' ')[0])}</button>` : i.hasPhoto ? `<button type="button" class="sm ghost" data-pimg="${esc(i.id)}">${esc(t('photo').split(' ')[0])}</button>` : ''}</div>`).join('') : `<span class="mut">${esc(t('none'))}</span>`}</div>
      <div class="sec"><h3>${esc(t('incidents'))}</h3>${inc.length ? inc.slice(0, 4).map(i => `<div class="hr"><span>${fmtD(i.ts)}</span><span class="chip ${i.sev === 'high' ? 'bad' : i.sev === 'med' ? 'warn' : ''}">${esc(t(i.sev))}</span><span>${esc(incType(i.type))}</span><span class="chip">${esc(t(i.status))}</span></div>`).join('') : `<span class="mut">${esc(t('none'))}</span>`}</div>
      <div class="foot mut">${esc(t('contract'))}: ${esc(p.contractEnd || '—')}</div>`);
  }
  /* back navigation: one history entry while a panel or form is open, so the phone back button and the Back button step back */
  let NAV = [], ovl = false, skipPop = false;
  const anyOpen = () => !$('#modal').hidden || !$('#drawer').hidden;
  function markOpen() { if (!ovl) { history.pushState({ gpo: 1 }, ''); ovl = true; } }
  function consume() { if (ovl && !anyOpen()) { ovl = false; skipPop = true; history.back(); } }
  function navPush(key, fn) { if ($('#drawer').hidden) NAV = []; if (!NAV.length || NAV[NAV.length - 1].k !== key) NAV.push({ k: key, fn }); markOpen(); }
  function stepBack() {
    if (!$('#modal').hidden) { $('#modal').hidden = true; $('#modal').innerHTML = ''; return; }
    if (!$('#drawer').hidden) { NAV.pop(); const prev = NAV[NAV.length - 1]; if (prev) { NAV.pop(); prev.fn(); } else $('#drawer').hidden = true; }
  }
  function backBtn() { stepBack(); consume(); }
  window.addEventListener('popstate', () => { if (skipPop) { skipPop = false; return; } if (ovl) { ovl = false; stepBack(); if (anyOpen()) markOpen(); } });
  function addBack(head, modal) {
    if (!head || head.querySelector('.bk')) return;
    const b = document.createElement('button'); b.type = 'button'; b.className = 'bk'; b.setAttribute('data-back', ''); b.textContent = t('back');
    head.insertBefore(b, head.firstChild);
    const x = head.querySelector('.x'); if (x && (modal || NAV.length < 2)) x.remove();
  }
  function setDrawer(html) { const d = $('#drawer'); d.innerHTML = html; addBack(d.querySelector('.dh'), false); }
  const closeDrawer = () => { $('#drawer').hidden = true; NAV = []; consume(); };

  /* ---------- modals ---------- */
  function modal(html, wide) { const m = $('#modal'); m.hidden = false; m.innerHTML = `<div role="dialog" aria-modal="true"${wide ? ' class="wide"' : ''}>${html}</div>`; addBack(m.querySelector('.mh, .guide > .row'), true); markOpen(); const f = m.querySelector('input,select,textarea,button'); if (f) f.focus(); }
  const closeModal = () => { $('#modal').hidden = true; $('#modal').innerHTML = ''; consume(); };
  const postSelect = (sel) => `<select name="post" required>${scoped().sort((a, b) => a.code.localeCompare(b.code)).map(p => `<option value="${p.id}"${p.id === sel ? ' selected' : ''}>${esc(p.code)} · ${esc(nm(p))}</option>`).join('')}</select>`;
  function readPhoto(file, cb, max, q) {
    if (!file) return cb(null);
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => { const k = Math.min(1, (max || 520) / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = img.width * k; c.height = img.height * k; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); cb(c.toDataURL('image/jpeg', q || .6)); };
    img.onerror = () => cb(null); img.src = url;
  }
  /* matching confirm dialog (replaces the browser's own confirm/prompt boxes) */
  function ask(title, text, okLabel, danger) {
    return new Promise(res => {
      modal(`<div class="mh"><h1>${esc(title)}</h1></div><p class="mut" style="margin:0">${esc(text)}</p><div class="row" style="margin-top:20px;justify-content:flex-end"><button type="button" class="ghost" data-ask="0">${esc(t('cancel'))}</button><button type="button" class="${danger ? 'danger' : ''}" data-ask="1">${esc(okLabel)}</button></div>`);
      $('#modal').querySelectorAll('[data-ask]').forEach(b => b.onclick = () => { closeModal(); res(b.dataset.ask === '1'); });
    });
  }
  function linkModal(u) { modal(`<div class="mh"><h1>${esc(t('link'))}</h1></div><input id="lnk" readonly dir="ltr" value="${esc(u)}" style="width:100%">`); const i = $('#lnk'); i.focus(); i.select(); }
  function viewImage(src) { if (!safeImg(src)) return; modal(`<div class="mh"><h1>${esc(t('photo').split(' ')[0])}</h1></div><img src="${safeImg(src)}" alt="" style="width:100%;border-radius:12px;display:block">`); }
  /* passwords: 12+ characters, letters and numbers, not the name part of the email */
  const pwProblem = (pw, email) => { pw = pw || ''; const nmPart = String(email || '').split('@')[0].toLowerCase(); return pw.length < 12 ? t('pwShort') : (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) ? t('pwMix') : (nmPart.length > 2 && pw.toLowerCase().includes(nmPart)) ? t('pwEmail') : /^(.)\1+$/.test(pw) ? t('pwMix') : ''; };
  const genPw = () => { const cs = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'; for (;;) { const a = new Uint32Array(14); crypto.getRandomValues(a); const p = Array.from(a, x => cs[x % cs.length]).join(''); if (!pwProblem(p)) return p; } };
  function pwForm(id, who) {
    modal(`<div class="mh"><h1>${esc(t('resetPw'))}</h1></div><form id="fPw" class="sform"><div class="fcard"><p class="mut" style="margin:0 0 12px">${esc(who || '')}</p>
      <div class="field"><label>${esc(t('pwHint'))}</label><div class="row" style="flex-wrap:nowrap"><input name="pw" type="text" required minlength="12" dir="ltr" autocomplete="off" style="flex:1"><button type="button" class="ghost sm" id="pwGen">${esc(t('pwGen'))}</button></div></div></div>
      <div class="sfoot"><button type="submit">${esc(t('save'))}</button></div></form>`);
    const f = $('#fPw'); $('#pwGen').onclick = () => { f.pw.value = genPw(); };
    f.onsubmit = e => { e.preventDefault(); const pr = pwProblem(f.pw.value); if (pr) return toast(pr); const b = f.querySelector('[type=submit]'); b.disabled = true; GP.remote.api('PATCH', { id, password: f.pw.value }).then(r => { b.disabled = false; if (r.error) return toast(r.error); closeModal(); toast(t('pwDone')); }); };
  }
  /* ---------- guided inspection: one question per screen, tap to answer ---------- */
  const PEND = new Set();
  const flushPending = () => { PEND.forEach(f => f()); PEND.clear(); };
  addEventListener('pagehide', flushPending);
  document.addEventListener('visibilitychange', () => { if (document.hidden) flushPending(); });
  const CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M7.5 12.5l3 3 6-7"/></svg>';
  const dueList = () => scoped().filter(p => ST[p.id].days == null || ST[p.id].days > 30).sort((a, b) => (ST[b.id].days ?? 999) - (ST[a.id].days ?? 999));
  /* choice buttons: real radios, nothing preselected, the save button waits until every group has an answer */
  const choices = (name, list, cls) => `<div class="${cls || 'tri'}">${list.map(([v, label]) => `<label><input type="radio" name="${name}" value="${v}"><span>${esc(label)}</span></label>`).join('')}</div>`;
  const tri = k => `<div class="qz"><b>${esc(t(k))}</b>${choices(k, [[5, t('triGood')], [3, t('triMid')], [1, t('triBad')]])}</div>`;
  const rating = s => t(s >= 75 ? 'triGood' : s >= 60 ? 'visitMid' : 'triBad');
  const photoField = () => `<label class="photo">${ic('cam')}<span>${esc(t('photoTake'))}</span><input type="file" name="photo" accept="image/*" capture="environment"></label>`;
  document.addEventListener('change', e => { const l = e.target.type === 'file' && e.target.closest('.photo'); if (l) { const on = !!e.target.files[0]; l.classList.toggle('on', on); l.querySelector('span').textContent = t(on ? 'photoAdded' : 'photoTake'); } });
  function gate(f, names, label, count) {
    const b = f.querySelector('[type=submit]'), up = () => { const n = names.filter(k => !f.querySelector(`[name="${k}"]:checked`)).length; b.disabled = !!n; b.textContent = n && count ? t('triLeft').replace('{n}', n) : label; };
    f.addEventListener('change', up); up();
  }
  const picked = (f, k) => (f.querySelector(`[name="${k}"]:checked`) || {}).value;
  const pickPost = (f, first, then) => {
    const L = first ? scoped().sort((a, b) => first.has(b.id) - first.has(a.id) || a.code.localeCompare(b.code)) : scoped().sort((a, b) => a.code.localeCompare(b.code));
    const row = p => `<button type="button" class="it2" data-p="${p.id}"><i class="dot ${ST[p.id].lvl}"></i><span class="g"><b>${esc(nm(p))}</b><span class="mut"><bdi>${esc(p.code)}</bdi> · ${esc(gname(p.gov))}</span></span><span class="chev">${ic('chev')}</span></button>`;
    f.innerHTML = `<h2 class="fh">${esc(t('pickPost'))}</h2><label class="srch">${ic('search')}<input type="search" autocomplete="off" aria-label="${esc(t('srPh'))}" placeholder="${esc(t('srPh'))}"></label><div data-list></div>`;
    const draw = q => { f.querySelector('[data-list]').innerHTML = L.filter(p => !q || [p.code, p.name_ar, p.name_en, p.name].some(x => String(x || '').toLowerCase().includes(q))).slice(0, 40).map(row).join('') || `<p class="mut">${esc(t('srNone'))}</p>`; };
    f.querySelector('input').oninput = e => draw(e.target.value.trim().toLowerCase()); draw('');
    f.querySelector('[data-list]').onclick = e => { const b = e.target.closest('[data-p]'); if (b) then(b.dataset.p); };
  };
  const postHead = id => { const p = postOf(id); return `<div class="ph"><b>${esc(nm(p))}</b><span class="mut"><bdi>${esc(p.code)}</bdi> · ${esc(gname(p.gov))}</span></div>`; };
  function inspectForm(id) {
    flushPending();
    const st = { id, done: false }, fl = () => $('#flow');
    modal(`<div class="mh"><h1>${esc(t('inspect'))}</h1><button type="button" class="x" data-modal-close aria-label="${esc(t('cancel'))}">✕</button></div><div id="flow"></div>`);
    function draw() {
      const f = fl(); if (!f) return;
      if (!st.id) return pickPost(f, new Set(dueList().map(p => p.id)), p => { st.id = p; draw(); });
      if (!st.done) {
        f.innerHTML = `${postHead(st.id)}<form class="sform"><h2 class="fh">${esc(t('visitAsk'))}</h2>${choices('rate', [[5, t('triGood')], [3, t('visitMid')], [1, t('triBad')]], 'tri rate')}
          <div class="field"><label>${esc(t('note'))}</label><textarea name="note"></textarea></div>${photoField()}<div class="sfoot"><button type="submit"></button></div></form>`;
        const form = f.querySelector('form'); gate(form, ['rate'], t('tdFinish'));
        form.onsubmit = e => {
          e.preventDefault(); const btn = form.querySelector('[type=submit]'), v = +picked(form, 'rate'); if (!v) return; btn.disabled = true;
          /* saved in the same shape as before: the one answer counts for every item, so scores and old records still work */
          const items = Object.fromEntries(ITEMS.map(k => [k, v]));
          readPhoto(form.querySelector('[name=photo]').files[0], ph => {
            const ins = { id: GP.uid(), postId: st.id, ts: Date.now(), items, score: v * 20, note: form.querySelector('[name=note]').value.trim(), photo: ph || undefined, by: GP.remote ? ME.id : (S.role.t === 'sup' ? S.role.id : 'admin') };
            D.inspections.push(ins); afterChange();
            /* saved to the database 8 seconds later, so Undo is real and nothing needs deleting */
            const commit = () => { PEND.delete(commit); clearTimeout(tm); GP.sync('inspections', 'insert', ins).then(ok => { if (!ok) { D.inspections = D.inspections.filter(x => x !== ins); afterChange(); toast(failMsg()); } }); };
            const tm = setTimeout(commit, 8000); PEND.add(commit); st.ins = ins; st.commit = commit; st.tm = tm; st.done = true; draw();
          });
        };
        return;
      }
      const next = dueList().find(p => p.id !== st.id), left = dueList().length, sc = st.ins.score;
      f.innerHTML = `<div class="fl-ok">${CHECK}<h2 style="margin:10px 0 4px">${esc(t('tdDone'))}</h2><span class="chip ${sc < 60 ? 'bad' : sc < 75 ? 'warn' : 'ok'}" style="font-size:18px">${esc(rating(sc))}</span></div>
        <div class="sfoot" style="flex-direction:column;align-items:stretch">${next ? `<button type="button" class="big" data-next data-hint="nextpost">${esc(t('tdNextPost').replace('{n}', left))}</button>` : ''}<button type="button" class="ghost" data-undo>${esc(t('tdUndo'))}</button><button type="button" class="ghost" data-modal-close>${esc(t('tdClose'))}</button></div>`;
      applyHints();
      f.querySelector('[data-undo]').onclick = () => { PEND.delete(st.commit); clearTimeout(st.tm); D.inspections = D.inspections.filter(x => x !== st.ins); closeModal(); afterChange(); toast(t('tdUndone')); };
      setTimeout(() => { const u = f.querySelector('[data-undo]'); if (u) u.hidden = true; }, 8000);
      const nx = f.querySelector('[data-next]'); if (nx) nx.onclick = () => { closeModal(); inspectForm(next.id); };
    }
    draw();
  }
  /* incident report on one screen: what happened, how serious, one sentence */
  function incidentForm(id) {
    modal(`<div class="mh"><h1>${esc(t('newInc'))}</h1><button type="button" class="x" data-modal-close aria-label="${esc(t('cancel'))}">✕</button></div><div id="flow"></div>`);
    const draw = pid => {
      const f = $('#flow'); if (!f) return;
      if (!pid) return pickPost(f, null, draw);
      f.innerHTML = `${postHead(pid)}<form class="sform"><h2 class="fh">${esc(t('tdWhatHappened'))}</h2>${choices('kind', INC_TYPES.map(k => [k, incType(k)]), 'opts')}
        <h2 class="fh">${esc(t('tdHowBad'))}</h2>${choices('sev', ['low', 'med', 'high'].map(k => [k, t(k)]))}
        <div class="field"><label>${esc(t('tdTellUs'))}</label><textarea name="text" required></textarea></div><div class="sfoot"><button type="submit"></button></div></form>`;
      const form = f.querySelector('form'), ta = form.querySelector('textarea'); gate(form, ['kind', 'sev'], t('tkSend'));
      form.onsubmit = e => {
        e.preventDefault(); const btn = form.querySelector('[type=submit]'), type = picked(form, 'kind'), sev = picked(form, 'sev'); if (!type || !sev || !ta.value.trim()) return ta.reportValidity(); btn.disabled = true;
        const inc = { id: GP.uid(), postId: pid, ts: Date.now(), type, sev, text: ta.value.trim(), status: 'open', by: GP.remote ? ME.id : (S.role.t === 'admin' ? 'admin' : S.role.id) };
        D.incidents.push(inc);
        GP.sync('incidents', 'insert', inc).then(ok => {
          if (!ok) { D.incidents.pop(); btn.disabled = false; toast(failMsg()); return; }
          closeModal(); afterChange(); toast(t('saved')); if (!$('#drawer').hidden) openPost(pid);
        });
      };
    };
    draw(id);
  }

  /* ---------- views ---------- */
  const TABS = { guard: [], qa: ['today', 'search', 'ops', 'more'], entry: ['today', 'entry'], admin: ['today', 'map', 'posts', 'insp', 'guards', 'voice', 'inc', 'ops', 'honour', 'entry', 'rep', 'data'], sup: ['today', 'search', 'map', 'posts', 'insp', 'guards', 'voice', 'inc', 'honour', 'rep', 'more'], client: ['today', 'map', 'posts', 'inc', 'rep'] };
  const tabsFor = () => { const a = (TABS[S.role.t] || []).slice(); if (S.role.t === 'admin' && GP.remote) a.push('users'); return a; };
  const noG = () => !!(GP.remote && ME && ME.role === 'client');
  const personOf = id => supOf(id) || (D.profiles || []).find(x => x.id === id);
  const failMsg = () => GP.remote ? t('saveFail') + (GP.remote.lastError ? ': ' + GP.remote.lastError : '') : t('noPhotoStore');
  /* ---------- Today: the one screen that says what to do next ---------- */
  const SEEN = (() => { try { return JSON.parse(lsGet('gp.seen') || '{}'); } catch (e) { return {}; } })();
  function applyHints() { document.querySelectorAll('[data-hint]').forEach(el => { if (!SEEN[el.dataset.hint]) el.classList.add('hint'); }); }
  document.addEventListener('click', e => {
    const h = e.target.closest('[data-hint]'); if (!h || SEEN[h.dataset.hint]) return;
    SEEN[h.dataset.hint] = 1; lsSet('gp.seen', JSON.stringify(SEEN)); document.querySelectorAll('[data-hint="' + h.dataset.hint + '"]').forEach(x => x.classList.remove('hint'));
  }, true);
  /* ---------- supervisor and inspector: My tasks, Search, More ---------- */
  const telOf = p => (D.guards.find(g => g.postId === p.id && g.status !== 'left' && g.phone) || {}).phone;
  const callBtn = phone => phone ? `<a class="bt ib" href="tel:${esc(String(phone).replace(/[^0-9+]/g, ''))}" aria-label="${esc(t('call'))}">${ic('phone')}</a>` : '';
  const dirBtn = p => p.lat != null ? `<a class="bt ib" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&amp;destination=${+p.lat},${+p.lng}" aria-label="${esc(t('dir'))}">${ic('map')}</a>` : '';
  const task = o => `<article class="tk${o.urgent ? ' urgent' : ''}"><div class="tk-top" data-open="${o.p.id}" role="button" tabindex="0"><span class="tk-ic">${ic(o.icon)}</span><div><span class="tag ${o.urgent ? 'bad' : 'warn'}">${esc(o.tag)}</span><b>${esc(nm(o.p))}</b>${o.sub ? `<span class="mut">${esc(o.sub)}</span>` : ''}<span class="mut"><bdi>${esc(o.p.code)}</bdi> · ${esc(gname(o.p.gov))}</span></div></div>
      <div class="tk-acts"><button type="button" class="${o.first ? '' : 'ghost'}" ${o.attr}${o.first ? ' data-hint="start"' : ''}>${esc(o.label)}</button>${callBtn(telOf(o.p))}${dirBtn(o.p)}</div></article>`;
  const secH = (k, n) => `<h2><span>${esc(t(k))}</span><span>${n}</span></h2>`;
  const band = (who, sub, pct) => `<div class="td-head band"><div><h1>${esc(t('tdHello').replace('{n}', who))}</h1><div class="mut">${esc(sub)}</div><div class="tbar"><i style="width:${Math.round(pct * 100)}%"></i></div></div></div>`;
  const doneToday = list => { const a = new Date().setHours(0, 0, 0, 0), L = list.filter(x => x.ts >= a && postOf(x.postId)); return L.length ? secH('tkDone', L.length) + L.slice(0, 5).map(x => `<div class="tk-done" data-open="${x.postId}">${CHECK}<span>${esc(nm(postOf(x.postId)))}</span></div>`).join('') : ''; };
  function viewTodaySup() {
    const P = scoped(), due = dueList(), isDue = new Set(due.map(p => p.id)), hot = P.filter(p => ST[p.id].lvl === 'bad').sort(bySeverity), isHot = new Set(hot.map(p => p.id)), rest = due.filter(p => !isHot.has(p.id)), done = P.length - due.length, n = hot.length + rest.length;
    const why = p => ST[p.id].r.slice(0, 2).map(k => t(k)).join(' · ');
    const card = (p, urgent, first) => task({ p, urgent, first, icon: urgent ? 'alert' : 'insp', tag: t(urgent ? 'tdUrgent' : 'tkDueTag'), sub: urgent ? why(p) : ST[p.id].days == null ? t('never_insp') : t('daysAgo', ST[p.id].days), label: t(isDue.has(p.id) ? 'tkInspect' : 'tkOpen'), attr: isDue.has(p.id) ? `data-act="inspect" data-id="${p.id}"` : `data-open="${p.id}"` });
    const more = (L, k) => L.length > k ? `<a class="bt all" href="#/posts">${esc(t('tkAll').replace('{n}', L.length))}</a>` : '';
    return `<div class="td">${band(nm(supOf(S.role.id)), t('tdMonth').replace('{a}', done).replace('{b}', P.length), P.length ? done / P.length : 1)}
      ${hot.length ? secH('tkNow', hot.length) + hot.slice(0, 3).map((p, i) => card(p, true, i === 0)).join('') + more(hot, 3) : ''}
      ${rest.length ? secH('tkDue', rest.length) + rest.slice(0, 5).map((p, i) => card(p, false, !hot.length && i === 0)).join('') + more(rest, 5) : ''}
      ${n ? '' : tdClear()}${doneToday(D.inspections.filter(x => x.by === meId()))}${tdFoot()}</div>`;
  }
  S.srch = { q: '', m: 'posts' };
  function srchList() {
    const q = S.srch.q.trim().toLowerCase(), P = scoped(), ids = new Set(P.map(p => p.id)), hit = (...a) => !q || a.some(x => String(x || '').toLowerCase().includes(q));
    const G = D.guards.filter(g => g.status !== 'left' && ids.has(g.postId)), cap = (L, f) => (L.slice(0, 40).map(f).join('') || `<p class="mut">${esc(t('srNone'))}</p>`) + (L.length > 40 ? `<p class="mut">${esc(t('srMore').replace('{n}', L.length - 40))}</p>` : '');
    if (S.srch.m === 'posts') return cap(P.filter(p => hit(p.code, p.name_ar, p.name_en, p.name) || (q && G.some(g => g.postId === p.id && hit(g.name_ar, g.name_en, g.name)))).sort(bySeverity),
      p => `<button type="button" class="it2" data-open="${p.id}"><i class="dot ${ST[p.id].lvl}"></i><span class="g"><b>${esc(nm(p))}</b><span class="mut"><bdi>${esc(p.code)}</bdi> · ${esc(gname(p.gov))}</span></span><span class="chev">${ic('chev')}</span></button>`);
    return cap(G.filter(g => { const p = postOf(g.postId); return hit(g.name_ar, g.name_en, g.name, g.phone, p && p.code); }),
      g => { const p = postOf(g.postId); return `<div class="it2"><button type="button" class="g" ${S.role.t === 'sup' ? `data-guard="${g.id}"` : `data-open="${g.postId}"`}>${avatar(g, 40)}<span class="g"><b>${esc(nm(g))}</b><span class="mut"><bdi>${esc(p.code)}</bdi> · ${esc(nm(p))}</span></span></button>${callBtn(g.phone)}</div>`; });
  }
  function viewSearch() {
    return `<div class="td"><h1>${esc(t('navSearch'))}</h1><label class="srch">${ic('search')}<input id="srchQ" type="search" autocomplete="off" placeholder="${esc(t('srPh'))}" aria-label="${esc(t('srPh'))}" value="${esc(S.srch.q)}"></label>
      <div class="seg2">${[['posts', 'posts'], ['guards', 'guards']].map(([m, k]) => `<button type="button" data-act="smode" data-id="${m}" aria-pressed="${S.srch.m === m}">${esc(t(k))}</button>`).join('')}</div><div id="srchRes">${srchList()}</div></div>`;
  }
  document.addEventListener('input', e => { if (e.target.id === 'srchQ') { S.srch.q = e.target.value; $('#srchRes').innerHTML = srchList(); } });
  document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('.tk-top')) e.target.click(); });
  function viewMore() {
    const tabs = tabsFor(), row = (attr, i, label, tag) => `<${tag || 'a'} ${attr}>${ic(i)}<span class="g">${esc(label)}</span><span class="chev">${ic('chev')}</span></${tag || 'a'}>`;
    const grp = (k, rows) => rows.length ? `<h2><span>${esc(t(k))}</span></h2><div class="group">${rows.join('')}</div>` : '';
    const links = vs => vs.filter(v => tabs.includes(v)).map(v => row(`href="#/${v}"`, v, vLabel(v)));
    return `<div class="td"><h1>${esc(t('navMore'))}</h1>${grp('hubWork', links(['map', 'posts', 'insp', 'inc', 'rep', 'ops']))}${grp('hubPeople', links(['guards', 'voice', 'honour']))}
      ${grp('mrGeneral', (S.role.t === 'qa' ? [row('type="button" data-act="note"', 'voice', t('privNote'), 'button')] : []).concat(row('type="button" data-act="guide"', 'help', t('guide'), 'button'), row('type="button" data-act="tips"', 'help', t('tdTips'), 'button')))}</div>`;
  }
  function viewTodayStaff() {
    if (S.role.t === 'sup') return viewTodaySup();
    const P = scoped(), sup = S.role.t === 'sup', who = sup ? nm(supOf(S.role.id)) : t('admin');
    const due = dueList(), hot = P.filter(p => ST[p.id].lvl === 'bad').sort(bySeverity);
    const good = P.filter(p => ST[p.id].lvl === 'ok').length, done = sup ? P.length - due.length : good, tot = P.length || 1, R = 40, C = 2 * Math.PI * R, pct = done / tot;
    const ring = `<div class="td-ring"><svg class="ring" viewBox="0 0 96 96" aria-hidden="true"><circle cx="48" cy="48" r="${R}" fill="none" class="rt" stroke-width="9"/><circle cx="48" cy="48" r="${R}" fill="none" class="rf ${pct > .7 ? 'ok' : pct > .4 ? 'warn' : 'bad'}" stroke-width="9" stroke-linecap="round" stroke-dasharray="${(C * pct).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 48 48)"/></svg><b>${Math.round(pct * 100)}%</b></div>`;
    const card = (p, label, hint, cls) => `<div class="td-card"><div class="im" data-open="${p.id}"><b><i class="dot ${ST[p.id].lvl}"></i>${esc(p.code)} · ${esc(nm(p))}</b><span class="mut">${esc(gname(p.gov))}${ST[p.id].days == null ? '' : ' · ' + esc(t('daysAgo', ST[p.id].days))}</span><span class="chips">${reasons(p.id)}</span></div><button class="go${cls ? ' ' + cls : ''}" ${sup ? `data-act="inspect" data-id="${p.id}"` : `data-open="${p.id}"`}${hint ? ' data-hint="start"' : ''}>${esc(label)}</button></div>`;
    const queue = sup ? due.slice(0, 3) : hot.slice(0, 5), title = sup ? 'tdNext' : 'tdAttn';
    const tiles = sup ? `<div class="td-tiles">${due.length ? `<button class="tile" data-act="inspectNext" data-hint="start"><svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4h6l1 2h3v14H5V6h3zM9 13l2 2 4-4"/></svg><b>${esc(t('tdInspectNext'))}</b><small>${esc(t('tdDueN').replace('{n}', due.length))}</small></button>` : ''}<button class="tile alt" data-act="incident"><svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l10 18H2zM12 10v5M12 18h.01"/></svg><b>${esc(t('tdReport'))}</b></button></div>` : '';
    return `<div class="td"><div class="td-head">${ring}<div><h1>${esc(t('tdHello').replace('{n}', who))}</h1><div class="mut">${esc(sup ? t('tdMonth').replace('{a}', done).replace('{b}', P.length) : t('tdGood').replace('{a}', good).replace('{b}', P.length))}</div></div></div>
      ${tiles}${queue.length ? `<h2>${esc(t(title))} · ${sup ? due.length : hot.length}</h2>${queue.map((p, i) => card(p, t(sup ? 'tdStart' : 'tdOpen'), !sup && i === 0)).join('')}` : `<div class="td-clear">${CHECK}<p>${esc(t('tdAllClear'))}</p></div>`}
      ${sup && hot.length ? `<h2>${esc(t('tdUrgent'))} · ${hot.length}</h2>${hot.slice(0, 3).map(p => card(p, t('tdOpen'), false, 'ghost')).join('')}` : ''}
      <p style="margin-top:28px;text-align:center"><button class="ghost sm" data-act="tips">${esc(t('tdTips'))}</button></p></div>`;
  }
  /* Today for the other roles: client, data entry, inspector. Same shape: a greeting, one ring, big tiles, then what needs doing. */
  const tdRing = pct => { const R = 40, C = 2 * Math.PI * R; return `<div class="td-ring"><svg class="ring" viewBox="0 0 96 96" aria-hidden="true"><circle cx="48" cy="48" r="${R}" fill="none" class="rt" stroke-width="9"/><circle cx="48" cy="48" r="${R}" fill="none" class="rf ${pct > .7 ? 'ok' : pct > .4 ? 'warn' : 'bad'}" stroke-width="9" stroke-linecap="round" stroke-dasharray="${(C * pct).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 48 48)"/></svg><b>${Math.round(pct * 100)}%</b></div>`; };
  const tdHead = (pct, who, sub) => `<div class="td-head">${tdRing(pct)}<div><h1>${esc(t('tdHello').replace('{n}', who))}</h1><div class="mut">${esc(sub)}</div></div></div>`;
  const tdTile = (act, label, sub, alt, extra) => `<button class="tile${alt ? ' alt' : ''}" data-act="${act}"${extra || ''}><b>${esc(label)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</button>`;
  const tdClear = () => `<div class="td-clear">${CHECK}<p>${esc(t('tdAllClear'))}</p></div>`;
  const tdFoot = () => `<p style="margin-top:28px;text-align:center"><button class="ghost sm" data-act="tips">${esc(t('tdTips'))}</button></p>`;
  function viewToday() { return S.role.t === 'client' ? viewTodayClient() : S.role.t === 'entry' ? viewTodayEntry() : S.role.t === 'qa' ? viewTodayQa() : viewTodayStaff(); }
  function viewTodayClient() {
    const P = scoped(), good = P.filter(p => ST[p.id].lvl === 'ok').length, need = P.filter(p => ST[p.id].lvl !== 'ok').sort(bySeverity);
    const card = p => `<div class="td-card"><div class="im" data-open="${p.id}"><b><i class="dot ${ST[p.id].lvl}"></i>${esc(p.code)} · ${esc(nm(p))}</b><span class="mut">${esc(gname(p.gov))}</span><span class="chips">${reasons(p.id)}</span></div><button class="go" data-open="${p.id}"${p.id === (need[0] || {}).id ? ' data-hint="start"' : ''}>${esc(t('tdOpen'))}</button></div>`;
    return `<div class="td">${tdHead(P.length ? good / P.length : 0, nm(cliOf(S.role.id)), t('tdGood').replace('{a}', good).replace('{b}', P.length))}
      ${need.length ? `<h2>${esc(t('tdAttn'))} · ${need.length}</h2>${need.slice(0, 5).map(card).join('')}` : tdClear()}${tdFoot()}</div>`;
  }
  function viewTodayEntry() {
    const act = D.guards.filter(g => g.status !== 'left'), miss = act.filter(noEm), noPin = D.posts.filter(p => p.lat == null).length;
    const card = g => { const p = postOf(g.postId); return `<div class="td-card"><div class="im"><b class="row" style="flex-wrap:nowrap;gap:10px">${avatar(g, 36)}${esc(nm(g))}</b><span class="mut">${esc(p ? p.code : '—')}</span><span class="chips"><span class="chip bad">${esc(t('emNo'))}</span></span></div><button class="go" data-act="editG" data-id="${g.id}"${g.id === (miss[0] || {}).id ? ' data-hint="start"' : ''}>${esc(t('tdFix'))}</button></div>`; };
    return `<div class="td">${tdHead(act.length ? (act.length - miss.length) / act.length : 1, t('r_entry'), t('tdEmDone').replace('{a}', act.length - miss.length).replace('{b}', act.length))}
      <div class="td-tiles">${tdTile('person', t('addGuard'), '', false)}${tdTile('addPost', t('addPost'), noPin ? t('tdNoPin').replace('{n}', noPin) : '', true)}</div>
      ${miss.length ? `<h2>${esc(t('tdToFill'))} · ${miss.length}</h2>${miss.slice(0, 5).map(card).join('')}` : tdClear()}${tdFoot()}</div>`;
  }
  function viewTodayQa() {
    const me = meId(), open = (D.missions || []).filter(m => m.inspector === me && m.status === 'open' && postOf(m.postId)).sort((a, b) => (a.due || '9').localeCompare(b.due || '9')), done = (D.audits || []).filter(a => a.inspector === me).length;
    const mineV = new Set((D.verifs || []).filter(v => v.inspector === me).map(v => v.refId)), toV = D.incidents.filter(i => i.status === 'open' && !mineV.has(i.id) && postOf(i.postId)).sort((a, b) => (b.sev === 'high') - (a.sev === 'high') || b.ts - a.ts);
    const today = new Date().toLocaleDateString('en-CA'), late = m => m.due && m.due < today;
    const U = open.filter(late).map(m => ({ m })).concat(toV.filter(i => i.sev === 'high').map(i => ({ i }))), M = open.filter(m => !late(m)), V = toV.filter(i => i.sev !== 'high');
    const card = (x, urgent, first) => x.m ? task({ p: postOf(x.m.postId), urgent, first, icon: 'insp', tag: t(urgent ? 'tkLate' : 'tkDueTag'), sub: t('dueBy') + ' ' + (x.m.due || '—'), label: t('tkVisit'), attr: `data-act="audit" data-id="${x.m.id}" data-post="${x.m.postId}"` })
      : task({ p: postOf(x.i.postId), urgent, first, icon: 'alert', tag: t(urgent ? 'tdUrgent' : x.i.sev), sub: incType(x.i.type), label: t('tkCheck'), attr: `data-act="verify" data-id="${x.i.id}"` });
    return `<div class="td">${band(aliasOf(insOf(me)), t('tdMissionsDone').replace('{a}', done).replace('{b}', open.length + done), open.length + done ? done / (open.length + done) : 1)}
      ${U.length ? secH('tkNow', U.length) + U.slice(0, 5).map((x, i) => card(x, true, i === 0)).join('') : ''}
      ${M.length ? secH('tkMis', M.length) + M.slice(0, 5).map((m, i) => card({ m }, false, !U.length && i === 0)).join('') : ''}
      ${V.length ? secH('verifyH', V.length) + V.slice(0, 5).map((i, k) => card({ i }, false, !U.length && !M.length && k === 0)).join('') : ''}
      ${U.length || M.length || V.length ? '' : tdClear()}${doneToday((D.audits || []).filter(a => a.inspector === me))}${tdFoot()}</div>`;
  }
  function viewPosts() {
    const list = filtered().sort((a, b) => {
      const k = S.sort.k, d = S.sort.d, A = ST[a.id], B = ST[b.id];
      const v = { status: () => bySeverity(a, b), code: () => a.code.localeCompare(b.code), name: () => nm(a).localeCompare(nm(b)), gov: () => gname(a.gov).localeCompare(gname(b.gov)), guards: () => A.guards - B.guards, score: () => (A.score ?? -1) - (B.score ?? -1), last: () => (A.days ?? 999) - (B.days ?? 999) }[k];
      return (v ? v() : 0) * d;
    });
    const th = (k, l, c) => `<th${c ? ` class="${c}"` : ''} data-sort="${k}">${esc(t(l))}${S.sort.k === k ? (S.sort.d > 0 ? ' ↑' : ' ↓') : ''}</th>`;
    return `<div class="wrap"><h1>${esc(t('posts'))}</h1><details class="card flt" style="margin-bottom:12px"${innerWidth > 860 || S.f.q || S.f.gov || S.f.client || S.f.sup || S.f.st ? ' open' : ''}><summary>${esc(t('tdFilter'))}</summary>${filtersHtml()}</details>
      <div class="mut" style="margin-bottom:6px">${list.length} ${esc(t('shown'))}</div>
      <div class="tscroll"><table><thead><tr>${th('status', 'status')}${th('code', 'code')}${th('name', 'name')}${th('gov', 'gov', 'hm')}${isClient() ? '' : `<th class="hm">${esc(t('sup'))}</th>`}${th('guards', 'gcount')}${th('last', 'last', 'hm')}${th('score', 'score')}</tr></thead><tbody>
      ${list.slice(0, S.lim).map(p => { const s = ST[p.id]; return `<tr data-open="${p.id}"><td>${dotChip(s.lvl)}</td><td>${esc(p.code)}</td><td>${esc(nm(p))}${p.lat == null ? ` <span class="chip warn">${esc(t('nopin'))}</span>` : ''}</td><td class="hm">${esc(gname(p.gov))}</td>${isClient() ? '' : `<td class="hm">${esc(nm(supOf(p.sup)))}</td>`}<td>${noG() ? '—' : s.guards + '/' + s.need}</td><td class="hm">${s.days == null ? esc(t('never')) : s.days === 0 ? esc(t('today')) : esc(t('daysAgo', s.days))}</td><td>${s.score == null ? '—' : s.score}</td></tr>`; }).join('')}</tbody></table></div>
      ${list.length > S.lim ? `<p><button class="ghost" data-more>${esc(t('more'))}</button></p>` : ''}</div>`;
  }
  function viewInsp() {
    const sup = S.f.sup, P = scoped().filter(p => !sup || p.sup === sup);
    const due = P.filter(p => ST[p.id].days == null || ST[p.id].days > 30).sort((a, b) => (ST[b.id].days ?? 999) - (ST[a.id].days ?? 999));
    const recent = D.inspections.filter(i => IX.pc[i.postId] && P.includes(IX.pc[i.postId])).sort((a, b) => b.ts - a.ts).slice(0, 30);
    return `<div class="wrap"><h1>${esc(t('insp'))}</h1>
      ${S.role.t === 'admin' ? `<div class="card" style="margin-bottom:12px;max-width:340px"><select data-f="sup"><option value="">${esc(t('allSups'))}</option>${D.sups.map(s => `<option value="${s.id}"${s.id === sup ? ' selected' : ''}>${esc(nm(s))} · ${esc(gname(s.gov))}</option>`).join('')}</select></div>` : ''}
      <h2>${esc(t('due'))} · ${due.length} ${esc(t('overdueN'))}</h2>
      <div class="lst">${due.slice(0, S.lim).map(p => `<div class="it"><div class="im" data-open="${p.id}"><b>${esc(p.code)} · ${esc(nm(p))}</b><span>${esc(gname(p.gov))} · ${ST[p.id].days == null ? esc(t('never')) : esc(t('daysAgo', ST[p.id].days))}</span></div><button class="sm" data-act="inspect" data-id="${p.id}">${esc(t('inspect1'))}</button></div>`).join('')}</div>
      ${due.length > S.lim ? `<p><button class="ghost" data-more>${esc(t('more'))}</button></p>` : ''}
      <h2>${esc(t('recent'))}</h2><div class="lst">${recent.map(i => `<div class="it" data-open="${i.postId}"><div class="im"><b>${esc(IX.pc[i.postId].code)} · ${esc(nm(IX.pc[i.postId]))}</b><span>${fmtD(i.ts)} · ${esc(i.by === 'admin' ? t('admin') : nm(personOf(i.by)))}</span></div><b class="sc ${i.score < 60 ? 'bad' : i.score < 75 ? 'warn' : 'ok'}">${esc(rating(i.score))}</b></div>`).join('')}</div></div>`;
  }
  function viewGuards() {
    const ids = new Set(scoped().map(p => p.id)), list = D.guards.filter(g => ids.has(g.postId));
    const short = scoped().filter(p => ST[p.id].guards < ST[p.id].need);
    return `<div class="wrap"><div class="row"><h1 style="margin:0">${esc(t('guards'))} · ${list.length}</h1><span class="sp"></span>${S.role.t === 'admin' ? `<button data-act="person">${esc(t('addPerson'))}</button>` : ''}</div>
      <h2>${esc(t('gaps'))} · ${short.length}</h2><div class="chips">${short.slice(0, 40).map(p => `<button class="chip" data-open="${p.id}" style="border:0;cursor:pointer;color:inherit">${esc(p.code)} (${esc(t('fewer'))} ${ST[p.id].need - ST[p.id].guards})</button>`).join('') || `<span class="mut">${esc(t('none'))}</span>`}</div>
      <h2>${esc(t('roster'))}</h2><div class="tscroll"><table><thead><tr><th>${esc(t('name'))}</th><th>${esc(t('phone'))}</th><th>${esc(t('post'))}</th><th class="hm">${esc(t('gov'))}</th><th class="hm">${esc(t('trained'))}</th><th class="hm">${esc(t('licensed'))}</th></tr></thead><tbody>
      ${list.slice(0, S.lim).map(g => { const p = postOf(g.postId); return `<tr data-guard="${g.id}"><td><span class="row" style="flex-wrap:nowrap">${avatar(g, 30)}${esc(nm(g))}</span></td><td dir="ltr">${esc(g.phone || '')}</td><td>${esc(p.code)}</td><td class="hm">${esc(gname(p.gov))}</td><td class="hm">${esc(t(g.trained ? 'yes' : 'no'))}</td><td class="hm">${esc(t(g.licensed ? 'yes' : 'no'))}</td></tr>`; }).join('')}</tbody></table></div>
      ${list.length > S.lim ? `<p><button class="ghost" data-more>${esc(t('more'))}</button></p>` : ''}</div>`;
  }
  function viewInc() {
    const ids = new Set(scoped().map(p => p.id)), st = S.f.st === 'closed' ? 'closed' : S.f.st === 'open' ? 'open' : '';
    const list = D.incidents.filter(i => ids.has(i.postId) && (!st || i.status === st)).sort((a, b) => (a.status === 'open' ? 0 : 1) - (b.status === 'open' ? 0 : 1) || b.ts - a.ts);
    return `<div class="wrap"><div class="row"><h1 style="margin:0">${esc(t('inc'))}</h1><span class="sp"></span><select data-f="st" style="width:auto"><option value="">${esc(t('allStatus'))}</option><option value="open"${st === 'open' ? ' selected' : ''}>${esc(t('open'))}</option><option value="closed"${st === 'closed' ? ' selected' : ''}>${esc(t('closed'))}</option></select><button data-act="incident">${esc(t('newInc'))}</button></div>
      <div class="lst" style="margin-top:12px">${list.slice(0, S.lim).map(i => `<div class="it inc"><div class="im"><div class="row" style="gap:8px"><span class="chip ${i.sev === 'high' ? 'bad' : i.sev === 'med' ? 'warn' : ''}">${esc(t(i.sev))}</span><b>${esc(incType(i.type))}</b><span class="sp"></span><span class="mut">${fmtD(i.ts)}</span></div><a href="#" data-open="${i.postId}" class="mut">${esc(IX.pc[i.postId].code)} · ${esc(nm(IX.pc[i.postId]))}</a><div>${esc(i['text_' + lang] || i.text)}</div><div class="row" style="gap:8px;margin-top:6px"><span class="chip ${i.status === 'open' ? 'warn' : 'ok'}">${esc(t(i.status))}</span>${S.role.t === 'admin' ? vChipFor(i.id) : ''}<span class="sp"></span>${canEdit() ? `<button class="sm ghost" data-toggle="${i.id}">${esc(t(i.status === 'open' ? 'closeInc' : 'reopen'))}</button>` : ''}</div></div></div>`).join('')}</div>
      ${list.length > S.lim ? `<p><button class="ghost" data-more>${esc(t('more'))}</button></p>` : ''}</div>`;
  }
  const avg = a => a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null;
  function stats(P) {
    const s = P.map(p => ST[p.id]), insp = s.filter(x => x.days != null && x.days <= 30).length, scores = s.filter(x => x.score != null).map(x => x.score);
    const due = s.reduce((a, x) => a + x.due, 0), missed = s.reduce((a, x) => a + x.missed, 0), ids = new Set(P.map(p => p.id));
    return { n: P.length, insp: P.length ? Math.round(insp / P.length * 100) : 0, avg: avg(scores), bad: s.filter(x => x.lvl === 'bad').length, due, missed, chk: due ? Math.round((due - missed) / due * 100) : null, open: D.incidents.filter(i => ids.has(i.postId) && i.status === 'open').length, guards: D.guards.filter(g => ids.has(g.postId)).length, nopin: P.filter(p => p.lat == null).length };
  }
  const bar = v => `<div class="bar"><i style="width:${v || 0}%"></i></div>`;
  function viewRep() {
    const P = scoped(), k = stats(P);
    const govRows = GP.GOVS.map(g => ({ g, s: stats(P.filter(p => p.gov === g.id)) })).filter(x => x.s.n);
    const supRows = D.sups.map(s => ({ s, k: stats(P.filter(p => p.sup === s.id)) })).filter(x => x.k.n).sort((a, b) => a.k.insp - b.k.insp);
    const worst = P.filter(p => ST[p.id].score != null).sort((a, b) => ST[a.id].score - ST[b.id].score).slice(0, 10);
    const cl = S.role.t === 'client' ? S.role.id : (S.f.client || '');
    return `<div class="wrap"><h1>${esc(t('rep'))}</h1>
      <div class="kpis">${[['k_posts', k.n], ['k_guards', noG() ? '—' : k.guards], ['k_insp', k.insp + '%'], ['k_avg', k.avg == null ? '—' : k.avg], ['k_open', k.open], ['k_chk', k.chk == null ? '—' : k.chk + '%'], ['k_nopin', k.nopin]].map(([l, v]) => `<div class="card kpi"><b>${v}</b><span>${esc(t(l))}</span></div>`).join('')}</div>
      <p class="mut">${esc(t('todayOnly'))}</p>
      <h2>${esc(t('clientRep'))}</h2><div class="row"><select id="repClient" style="max-width:320px"><option value="">${esc(t('pickClient'))}</option>${D.clients.filter(c => S.role.t !== 'client' || c.id === S.role.id).map(c => `<option value="${c.id}"${c.id === cl ? ' selected' : ''}>${esc(nm(c))}</option>`).join('')}</select><button data-act="print">${esc(t('printRep'))}</button></div>
      <h2>${esc(t('byGov'))}</h2><div class="tscroll"><table><thead><tr><th>${esc(t('gov'))}</th><th>${esc(t('k_posts'))}</th><th>${esc(t('k_insp'))}</th><th>${esc(t('k_avg'))}</th><th>${esc(t('bad'))}</th></tr></thead><tbody>
      ${govRows.map(({ g, s }) => `<tr><td>${esc(g[lang])}</td><td>${s.n}</td><td><div class="row">${bar(s.insp)}<span>${s.insp}%</span></div></td><td>${s.avg == null ? '—' : s.avg}</td><td>${s.bad}</td></tr>`).join('')}</tbody></table></div>
      ${isClient() ? '' : `<h2>${esc(t('bySup'))}</h2><div class="tscroll"><table><thead><tr><th>${esc(t('sup'))}</th><th>${esc(t('gov'))}</th><th>${esc(t('k_posts'))}</th><th>${esc(t('k_insp'))}</th><th>${esc(t('k_avg'))}</th></tr></thead><tbody>
      ${supRows.map(({ s, k }) => `<tr><td>${esc(nm(s))}</td><td>${esc(gname(s.gov))}</td><td>${k.n}</td><td><div class="row">${bar(k.insp)}<span>${k.insp}%</span></div></td><td>${k.avg == null ? '—' : k.avg}</td></tr>`).join('')}</tbody></table></div>`}
      <h2>${esc(t('worst'))}</h2>${worst.map(p => liPost(p)).join('')}</div>`;
  }
  function printClient(cid) {
    const c = cliOf(cid); if (!c) return toast(t('pickClient'));
    const P = D.posts.filter(p => p.client === cid), k = stats(P), since = Date.now() - 30 * DAY;
    $('#print').innerHTML = `<h1>${esc(t('clientRep'))}: ${esc(nm(c))}</h1><p>${esc(t('period'))}: ${fmtD(Date.now())}</p>
      <p>${esc(t('k_posts'))}: <b>${k.n}</b> · ${esc(t('k_insp'))}: <b>${k.insp}%</b> · ${esc(t('k_avg'))}: <b>${k.avg == null ? '—' : k.avg}</b> · ${esc(t('k_open'))}: <b>${k.open}</b></p>
      <table><thead><tr><th>${esc(t('code'))}</th><th>${esc(t('name'))}</th><th>${esc(t('gov'))}</th><th>${esc(t('last'))}</th><th>${esc(t('score'))}</th><th>${esc(t('status'))}</th><th>${esc(t('thirtyInc'))}</th></tr></thead><tbody>
      ${P.map(p => `<tr><td>${esc(p.code)}</td><td>${esc(nm(p))}</td><td>${esc(gname(p.gov))}</td><td>${ST[p.id].last ? fmtD(ST[p.id].last.ts) : esc(t('never'))}</td><td>${ST[p.id].score ?? '—'}</td><td>${esc(t(ST[p.id].lvl))}</td><td>${(IX.inc[p.id] || []).filter(i => i.ts > since).length}</td></tr>`).join('')}</tbody></table>`;
    window.print();
  }

  /* ---------- import / export ---------- */
  function parseCSV(txt) {
    const rows = []; let row = [], f = '', q = false;
    for (let i = 0; i < txt.length; i++) {
      const c = txt[i];
      if (q) { if (c === '"') { if (txt[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"') q = true; else if (c === ',' || c === '\t') { row.push(f); f = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && txt[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; } else f += c;
    }
    if (f || row.length) { row.push(f); rows.push(row); }
    return rows.filter(r => r.some(x => x.trim()));
  }
  const norm = s => String(s || '').trim().toLowerCase();
  function analysePosts(txt, existing) {
    const rows = parseCSV(txt), res = { ok: [], noPin: 0, out: 0, dup: 0, gov: 0, n: 0 };
    if (rows.length < 2) return res;
    const h = rows[0].map(norm), ix = k => h.indexOf(k), seen = new Set(existing);
    rows.slice(1).forEach(r => {
      const g = k => (ix(k) >= 0 ? (r[ix(k)] || '').trim() : '');
      const code = g('code'); if (!code) return; res.n++;
      if (seen.has(code)) { res.dup++; return; } seen.add(code);
      const gv = GP.GOVS.find(x => [x.id, norm(x.en), norm(x.ar)].includes(norm(g('governorate')))); if (!gv) res.gov++;
      let lat = parseFloat(g('lat')), lng = parseFloat(g('lng')); if (isNaN(lat) || isNaN(lng)) { lat = lng = null; res.noPin++; }
      else if (lat < 32 || lat > 37.5 || lng < 35.5 || lng > 42.5) { res.out++; lat = lng = null; }
      const n = Math.max(1, parseInt(g('guards_per_shift')) || 1);
      let shifts = g('shifts').split(/[;|]/).map(x => x.trim().match(/^(\d{1,2})\s*-\s*(\d{1,2})$/)).filter(Boolean).map(m => ({ s: +m[1], e: +m[2], n }));
      if (!shifts.length) shifts = [{ s: 6, e: 18, n }, { s: 18, e: 6, n }];
      res.ok.push({ code, name: g('name') || code, client: g('client'), gov: gv ? gv.id : '', lat, lng, shifts, sup: g('supervisor'), contractEnd: g('contract_end') });
    });
    return res;
  }
  function importPosts(res, mode) {
    let next = mode === 'replace' ? { v: 1, sample: false, posts: [], guards: [], sups: [], clients: [], inspections: [], checkins: [], incidents: [], notes: [], missions: [], audits: [], inspectors: [], verifs: [] } : D;
    const byName = (arr, name, mk) => { const k = norm(name); if (!k) return ''; let o = arr.find(x => norm(x.name_en) === k || norm(x.name_ar) === k || norm(x.name) === k); if (!o) { o = mk(); arr.push(o); } return o.id; };
    res.ok.forEach(r => {
      next.posts.push({ id: GP.uid(), code: r.code, name: r.name, client: byName(next.clients, r.client, () => ({ id: GP.uid(), name: r.client })), gov: r.gov, lat: r.lat, lng: r.lng, shifts: r.shifts,
        sup: byName(next.sups, r.sup, () => ({ id: GP.uid(), name: r.sup, gov: r.gov })), contractEnd: r.contractEnd });
    });
    next.sample = next.sample && mode !== 'replace'; D = GP.replace(next); calc();
  }
  function analyseUpdates(txt) {
    const rows = parseCSV(txt), res = { list: [], same: 0, unknown: 0, supMiss: 0, n: 0 };
    if (rows.length < 2) return res;
    const h = rows[0].map(norm), ix = k => h.indexOf(k), byCode = Object.fromEntries(D.posts.map(p => [p.code, p]));
    const clientName = id => (D.clients.find(c => c.id === id) || {}).name || '';
    rows.slice(1).forEach(r => {
      const g = k => (ix(k) >= 0 ? (r[ix(k)] || '').trim() : ''), code = g('code'); if (!code) return; res.n++;
      const p = byCode[code]; if (!p) { res.unknown++; return; }
      const ch = {}, name = g('name'), cl = g('client'), gn = parseInt(g('guards_per_shift')), sup = g('supervisor');
      if (name && name !== p.name) ch.name = name;
      if (cl && norm(cl) !== norm(clientName(p.client))) ch.client = cl;
      if (gn > 0 && (p.shifts || []).some(s => s.n !== gn)) ch.guards = gn;
      if (sup) { const s = D.sups.find(x => norm(x.name) === norm(sup)); if (!s) res.supMiss++; else if (s.id !== p.sup) ch.sup = s.id; }
      if (Object.keys(ch).length) res.list.push({ post: p, ch }); else res.same++;
    });
    return res;
  }
  async function applyUpdates(res) {
    const cid = {}, newC = []; D.clients.forEach(c => cid[norm(c.name)] = c.id);
    res.list.forEach(({ ch }) => { if (ch.client) { const k = norm(ch.client); if (!cid[k]) { const c = { id: GP.uid(), name: ch.client }; cid[k] = c.id; newC.push(c); } } });
    if (newC.length) { if (GP.remote && !(await GP.syncMany('clients', newC))) return -1; newC.forEach(c => D.clients.push(c)); }
    let done = 0;
    for (const { post, ch } of res.list) {
      const np = { ...post };
      if (ch.name) np.name = ch.name;
      if (ch.client) np.client = cid[norm(ch.client)];
      if (ch.guards) np.shifts = (post.shifts || []).map(s => ({ ...s, n: ch.guards }));
      if (ch.sup) np.sup = ch.sup;
      if (GP.remote && !(await GP.sync('posts', 'update', np))) return -1 - done;
      Object.assign(post, np); done++;
    }
    if (!GP.remote) GP.save(); calc(); return done;
  }
  async function importGuards(txt) {
    const rows = parseCSV(txt); if (rows.length < 2) return 0;
    const h = rows[0].map(norm), ix = k => h.indexOf(k), byCode = Object.fromEntries(D.posts.map(p => [p.code, p])), add = [];
    rows.slice(1).forEach(r => { const g = k => (ix(k) >= 0 ? (r[ix(k)] || '').trim() : ''), p = byCode[g('post_code')]; if (!p || !g('name')) return; add.push({ id: GP.uid(), name: g('name'), phone: g('phone'), postId: p.id, shift: Math.max(0, (parseInt(g('shift')) || 1) - 1), trained: false, licensed: false, emName: g('emergency_name'), emRel: g('emergency_relation'), emPhone: g('emergency_phone'), phone2: g('phone2'), area: g('area'), start: g('start_date'), ...(canPay() && g('salary') !== '' && !isNaN(parseFloat(g('salary'))) ? { salary: parseFloat(g('salary')), cur: /^syp|sp|ل\.?س/i.test(g('salary_currency')) ? 'SYP' : 'USD' } : {}) }); });
    if (!add.length) return 0;
    if (!(await GP.syncMany('guards', add))) { toast(failMsg()); return 0; }
    const pays = add.filter(g => g.salary != null).map(g => ({ id: g.id, salary: g.salary, cur: g.cur }));
    if (GP.remote && pays.length && !(await GP.syncMany('guard_pay', pays))) { toast(failMsg()); return 0; }
    add.forEach(g => D.guards.push(g)); if (!GP.remote) GP.save(); calc(); return add.length;
  }
  async function importPostsRemote(res) {
    const cid = {}, newC = []; D.clients.forEach(c => cid[norm(c.name)] = c.id);
    res.ok.forEach(r => { const k = norm(r.client); if (k && !cid[k]) { const c = { id: GP.uid(), name: r.client }; cid[k] = c.id; newC.push(c); } });
    if (newC.length) { if (!(await GP.syncMany('clients', newC))) return -1; newC.forEach(c => D.clients.push(c)); }
    const supBy = {}; D.sups.forEach(x => supBy[norm(x.name)] = x.id); let miss = 0;
    const posts = res.ok.map(r => { const sid = supBy[norm(r.sup)] || null; if (r.sup && !sid) miss++; return { id: GP.uid(), code: r.code, name: r.name, client: cid[norm(r.client)] || null, gov: r.gov, lat: r.lat, lng: r.lng, shifts: r.shifts, sup: sid, contractEnd: /^\d{4}-\d{2}-\d{2}$/.test(r.contractEnd) ? r.contractEnd : null }; });
    if (!(await GP.syncMany('posts', posts))) return -1;
    posts.forEach(p => D.posts.push(p)); calc(); return miss;
  }
  function download(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: type || 'text/csv' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
  const csvCell = v => { v = String(v == null ? '' : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  function viewData() {
    if (GP.remote) S.imp.mode = 'add';
    const res = analysePosts(S.imp.posts, S.imp.mode === 'replace' ? [] : D.posts.map(p => p.code));
    return `<div class="wrap"><h1>${esc(t('data'))}</h1>
      <div class="card"><h2 style="margin-top:0">${esc(t('importTitle'))}</h2>
        <ol class="imp-steps">
          <li><span class="n">1</span><div><b>${esc(t('wzStep1'))}</b><div class="row" style="margin:8px 0"><button class="ghost" data-act="tmpl">${esc(t('tmpl'))}</button></div>
            <details><summary>${esc(t('wzCols'))}</summary><p class="mut">${esc(t('importHelp'))}</p><code style="display:block;overflow:auto;padding:8px;background:var(--chip);border-radius:8px">code,name,client,governorate,lat,lng,guards_per_shift,shifts,supervisor,contract_end</code></details></div></li>
          <li><span class="n">2</span><div><b>${esc(t('wzStep2'))}</b><div class="row" style="margin:8px 0"><label class="ghost" style="border:1px solid var(--line);border-radius:8px;padding:9px 14px;cursor:pointer;font-weight:600">${esc(t('upload'))}<input type="file" id="csvFile" accept=".csv,.tsv,.txt" style="display:none"></label></div>
            <details${S.imp.posts ? ' open' : ''}><summary>${esc(t('wzOrPaste'))}</summary><textarea id="csvText" aria-label="CSV">${esc(S.imp.posts)}</textarea></details></div></li>
          <li><span class="n">3</span><div><b>${esc(t('wzStep3'))}</b>
            ${GP.remote ? '' : `<div class="row" style="margin:10px 0"><label><input type="radio" name="impMode" value="replace" style="width:auto;min-height:0"${S.imp.mode === 'replace' ? ' checked' : ''}> ${esc(t('replaceAll'))}</label><label><input type="radio" name="impMode" value="add" style="width:auto;min-height:0"${S.imp.mode === 'add' ? ' checked' : ''}> ${esc(t('addTo'))}</label></div>`}
            <div class="chips" id="impRes" style="margin:8px 0">${res.n ? `<span class="chip ok">${res.ok.length} ${esc(t('rowsOk'))}</span>${res.noPin ? `<span class="chip warn">${res.noPin} ${esc(t('rowsNoPin'))}</span>` : ''}${res.out ? `<span class="chip warn">${res.out} ${esc(t('rowsOut'))}</span>` : ''}${res.dup ? `<span class="chip warn">${res.dup} ${esc(t('rowsDup'))}</span>` : ''}${res.gov ? `<span class="chip warn">${res.gov} ${esc(t('rowsGov'))}</span>` : ''}` : `<span class="mut">${esc(t('rowsEmpty'))}</span>`}</div>
            ${supNotice(res)}
            <button data-act="import"${res.ok.length ? '' : ' disabled'}>${esc(t('importBtn'))}</button></div></li></ol></div>
      <div class="card" style="margin-top:12px"><h2 style="margin-top:0">${esc(t('updTitle'))}</h2><p class="mut">${esc(t('updHelp'))}</p>
        <div class="row" style="margin:8px 0"><label class="ghost" style="border:1px solid var(--line);border-radius:8px;padding:9px 14px;cursor:pointer;font-weight:600">${esc(t('upload'))}<input type="file" id="uFile" accept=".csv,.tsv,.txt" style="display:none"></label></div>
        <details${S.imp.upd ? ' open' : ''}><summary>${esc(t('wzOrPaste'))}</summary><textarea id="uText" aria-label="update CSV">${esc(S.imp.upd)}</textarea></details>
        ${(() => { const u = analyseUpdates(S.imp.upd); return `<div class="chips" style="margin:8px 0">${u.n ? `<span class="chip ok">${u.list.length} ${esc(t('updWill'))}</span><span class="chip">${u.same} ${esc(t('updSame'))}</span>${u.unknown ? `<span class="chip warn">${u.unknown} ${esc(t('updUnknown'))}</span>` : ''}${u.supMiss ? `<span class="chip warn">${u.supMiss} ${esc(t('updSup'))}</span>` : ''}` : `<span class="mut">${esc(t('rowsEmpty'))}</span>`}</div><button data-act="updPosts"${u.list.length ? '' : ' disabled'}>${esc(t('updBtn'))}</button>`; })()}</div>
      <div class="card" style="margin-top:12px"><h2 style="margin-top:0">${esc(t('guardsImport'))}</h2><p class="mut">${esc(t('guardsHelp'))}</p><details${S.imp.guards ? ' open' : ''}><summary>${esc(t('wzOrPaste'))}</summary><textarea id="gText" aria-label="guards CSV">${esc(S.imp.guards)}</textarea></details><p><button data-act="importG">${esc(t('importBtn'))}</button></p></div>
      <div class="card" style="margin-top:12px"><h2 style="margin-top:0">${esc(t('backup'))}</h2>${GP.remote ? '' : `<p class="mut">${esc(t('storeNote'))} ${esc(t('stored'))}: ${GP.size()} ${esc(t('kb'))}</p>`}
        <div class="row"><button class="ghost" data-act="expCsv">${esc(t('exportCsv'))}</button>${GP.remote ? '' : `<button class="ghost" data-act="expJson">${esc(t('exportJson'))}</button>
        <label class="ghost" style="border:1px solid var(--line);border-radius:8px;padding:9px 14px;cursor:pointer;font-weight:600">${esc(t('restore'))}<input type="file" id="jsonFile" accept=".json" style="display:none"></label><button class="danger" data-act="reset">${esc(t('reset'))}</button>`}</div></div></div>`;
  }

  /* ---------- guard check-in ---------- */
  const distM = (a, b, c, d) => { const R = 6371e3, r = x => x * Math.PI / 180, dl = r(c - a), dn = r(d - b), x = Math.sin(dl / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(dn / 2) ** 2; return Math.round(2 * R * Math.asin(Math.sqrt(x))); };
  /* a shift is "running" from the start check-in until the guard ends it (or the server closes it at the scheduled end) */
  const openShift = gid => gid ? D.checkins.filter(c => c.guardId === gid && !c.endTs && c.ts > Date.now() - 3 * DAY).sort((a, b) => b.ts - a.ts)[0] : null;
  const hrsTxt = v => { const m = Math.max(0, Math.round(v / 60000)); return Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0'); };
  /* opens the post's pin in the phone's map app, with directions from where the guard is */
  const mapsBtn = p => p.lat == null || p.lng == null ? '' : `<a href="https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(p.lat + ',' + p.lng)}" target="_blank" rel="noopener" style="display:block;text-align:center;border:1px solid var(--line);border-radius:8px;padding:10px 14px;margin-top:10px;font-weight:600;text-decoration:none">${esc(t('ciMaps'))}</a>`;
  function viewCheckin() {
    const p = D.posts.find(x => x.code.toLowerCase() === S.ci.code.trim().toLowerCase()), gd = p ? (IX.gd[p.id] || []) : [];
    const h = new Date().getHours(); let cur = 0; if (p) p.shifts.forEach((s, i) => { if (s.s <= h) cur = i; });
    const gsel = ME && ME.guard_id ? ME.guard_id : (gd.find(g => g.id === S.ci.gid) || gd.find(g => g.shift === cur) || gd[0] || {}).id, og = openShift(gsel);
    const waiting = GP.remote ? GP.remote.pending() : 0, noSig = GP.remote && GP.remote.offline();
    return `<div class="ci">${noSig || waiting ? `<div class="msg warn" style="margin-bottom:10px">${esc(waiting ? t('ciWaiting').replace('{n}', waiting) : t('ciNoSignal'))}</div>` : ''}<div class="row"><h1 style="margin:0">${esc(t('ciTitle'))}</h1><span class="sp"></span>${GP.remote ? `<button class="ghost sm" data-out>${esc(t('signOut'))}</button>` : ''}<button class="ghost sm" data-lang>${esc(t('lang'))}</button></div>
      <details class="ci-code"${p ? '' : ' open'}><summary>${esc(p ? t('tdChange') : t('ciCode'))}</summary><div class="field" style="margin-top:10px"><label>${esc(t('ciCode'))}</label><div class="row"><input id="ciCode" value="${esc(S.ci.code)}" style="flex:1" placeholder="DAM-001" autocapitalize="characters"><button id="ciFind">${esc(t('ciFind'))}</button></div></div></details>
      ${S.ci.code && !p ? `<div class="msg bad">${esc(t('ciNone'))}</div>` : ''}
      ${p ? `<div class="card"><b>${esc(nm(p))}</b><div class="mut">${esc(gname(p.gov))}</div>${mapsBtn(p)}</div>
        ${GP.remote && ME && ME.guard_id ? `<div class="card" style="margin-top:12px"><div class="mut">${esc(t('ciMe'))}</div><b>${esc(nm(D.guards.find(g => g.id === ME.guard_id) || ME))}</b><input type="hidden" id="ciGuard" value="${esc(ME.guard_id)}"></div>` : `<div class="field" style="margin-top:12px"><label>${esc(t('ciWho'))}</label><select id="ciGuard">${gd.map(g => `<option value="${g.id}" ${g.id === gsel ? 'selected' : ''}>${esc(nm(g))} · ${esc(t('shiftN'))} ${g.shift + 1}</option>`).join('') || `<option value="">${esc(t('noGuard'))}</option>`}</select></div>`}
        <input type="hidden" id="ciShift" value="${cur}">
        ${og ? `<div class="card" style="margin-top:12px"><b>${esc(t('ciOpen'))}</b><div class="mut" dir="ltr">${esc(t('ciSince').replace('{t}', fmtT(og.ts)).replace('{h}', hrsTxt(Date.now() - og.ts)))}</div>${og.pending ? `<div class="mut">${esc(t('ciPending'))}</div>` : ''}</div>
        <button class="here" id="ciEnd" data-hint="here"><svg viewBox="0 0 24 24" width="44" height="44" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/></svg><span>${esc(t('ciEndBtn'))}</span></button>
        ${GP.remote ? '' : `<p><button class="ghost" id="ciEndSim" style="width:100%">${esc(t('ciEndSim'))}</button></p>`}<div id="ciMsg"></div>` : `
        <button class="here" id="ciGo" data-hint="here"><svg viewBox="0 0 24 24" width="44" height="44" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-6.2-7-11a7 7 0 1 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/></svg><span>${esc(t('ciBtn'))}</span></button>
        <ol class="ci-steps" id="ciSteps"><li class="cur">${esc(t('tdStGps'))}</li><li>${esc(t('tdStCam'))}</li><li>${esc(t('tdStOk'))}</li></ol>
        <input type="file" id="ciSelfie" accept="image/*" capture="user" hidden>
        ${GP.remote ? '' : `<p><button class="ghost" id="ciSim" style="width:100%">${esc(t('ciSim'))}</button></p>`}<div id="ciMsg"></div>`}` : ''}
      <p><button class="ghost" data-act="concern" style="width:100%">${lockIcon} ${esc(t('conLine'))}</button></p>
      <p><a href="#/today" data-exit>${esc(t('ciBack'))}</a></p></div>`;
  }
  /* GPS plus selfie. The phone sends where it is and a photo; the database decides distance, time and "on time", so none of it can be faked from the browser. */
  function saveCheckin(p, pos, photo) {
    const gid = $('#ciGuard') ? $('#ciGuard').value : null, d = p.lat != null ? distM(pos.lat, pos.lng, p.lat, p.lng) : null;
    const ok = d != null && d <= 150 && (pos.acc || 0) <= 200;
    const row = { id: GP.uid(), postId: p.id, guardId: gid || null, shift: +$('#ciShift').value, ts: Date.now(), lat: pos.lat, lng: pos.lng, acc: pos.acc == null ? null : Math.round(pos.acc), ok, dist: d == null ? null : Math.round(d), by: ME ? ME.id : null };
    const m = $('#ciMsg'); m.innerHTML = `<div class="msg">${esc(t('ciSending'))}</div>`;
    D.checkins.push(row);
    /* no signal: keep the start (with its selfie) on the phone; it is sent by itself later and marked "sent late" */
    const keep = () => { row.pending = true; row.late = true; if (GP.remote.queueStart({ ...row, photo })) { ciStep(3); calc(); m.innerHTML = `<div class="msg warn">${esc(t('ciQueued'))}</div>`; $('#ciGo').hidden = true; } else { D.checkins.pop(); m.innerHTML = `<div class="msg bad">${esc(t('ciStoreFull'))}</div>`; } };
    if (GP.remote && GP.remote.offline()) { keep(); return; }
    GP.sync('checkins', 'insert', { ...row, photo }).then(saved => {
      if (!saved) {
        const e = (GP.remote && GP.remote.lastError) || '';
        if (GP.remote && /No connection/i.test(e)) { keep(); return; }
        D.checkins.pop();
        m.innerHTML = `<div class="msg bad">${esc(/Already checked in/i.test(e) ? t('ciDup') : /selfie/i.test(e) ? t('ciNeedSelfie') : /Location/i.test(e) ? t('ciNoGps') : failMsg())}</div>`; return;
      }
      ciStep(3); if (navigator.vibrate) navigator.vibrate([30, 40, 30]); calc(); m.innerHTML = `<div class="msg ${ok ? 'ok' : 'warn'}">${esc(p.lat == null ? t('ciNoPin') : ok ? t('ciOk') : t('ciAway').replace('{d}', Math.round(d)))}</div>`;
      $('#ciGo').hidden = true;
    });
  }
  document.addEventListener('click', e => { if (e.target.closest('[data-exit]') && !GP.remote && S.role.t === 'guard') { S.role = { t: 'admin' }; setTimeout(render, 0); } });
  /* ending a shift: the server finds the running shift, stamps the time and measures the distance */
  function endNow(o, pos, m) {
    if (!o) { m.innerHTML = `<div class="msg bad">${esc(t('ciNoOpen'))}</div>`; return; }
    m.innerHTML = `<div class="msg">${esc(t('ciEnding'))}</div>`;
    const fin = (ts, ok, dist) => { o.endTs = ts; o.endOk = ok; o.endDist = dist; o.endAuto = false; calc(); if (navigator.vibrate) navigator.vibrate([30, 40, 30]); m.innerHTML = `<div class="msg ${ok ? 'ok' : 'warn'}">${esc(ok ? t('ciEnded').replace('{h}', hrsTxt(ts - o.ts)) : t('ciEndAway').replace('{d}', dist == null ? '?' : dist))}</div>`; if ($('#ciEnd')) $('#ciEnd').hidden = true; if ($('#ciEndSim')) $('#ciEndSim').hidden = true; };
    const keepEnd = () => {
      const pp = postOf(o.postId), d = pp && pp.lat != null ? distM(pos.lat, pos.lng, pp.lat, pp.lng) : null, ok = d != null && d <= 150 && (pos.acc || 0) <= 200;
      if (!GP.remote.queueEnd(pos, { ok, dist: d })) { m.innerHTML = `<div class="msg bad">${esc(t('ciStoreFull'))}</div>`; return; }
      o.endTs = Date.now(); o.endOk = ok; o.endDist = d; o.endAuto = false; o.endLate = true; o.pending = true; calc();
      m.innerHTML = `<div class="msg warn">${esc(t('ciEndQueued'))}</div>`; if ($('#ciEnd')) $('#ciEnd').hidden = true; if ($('#ciEndSim')) $('#ciEndSim').hidden = true;
    };
    if (GP.remote && GP.remote.offline()) { keepEnd(); return; }
    if (GP.remote) GP.remote.endShift(pos).then(r => {
      if (r.error && /No connection/i.test(r.error)) { keepEnd(); return; }
      if (r.error) { m.innerHTML = `<div class="msg bad">${esc(/No open shift/i.test(r.error) ? t('ciNoOpen') : /Location/i.test(r.error) ? t('ciNoGps') : failMsg())}</div>`; return; }
      fin(r.end_ts, r.end_ok, r.end_dist);
    });
    else { const pp = postOf(o.postId), d = pp && pp.lat != null ? distM(pos.lat, pos.lng, pp.lat, pp.lng) : null; fin(Date.now(), d != null && d <= 150 && (pos.acc || 0) <= 200, d); }
  }
  const ciStep = n => document.querySelectorAll('#ciSteps li').forEach((li, i) => { li.className = i < n ? 'done' : i === n ? 'cur' : ''; });
  function bindCheckin() {
    const go = $('#ciGo'), sim = $('#ciSim'), p = D.posts.find(x => x.code.toLowerCase() === S.ci.code.trim().toLowerCase());
    $('#ciFind').onclick = () => { S.ci.code = $('#ciCode').value; render(); };
    $('#ciCode').onkeydown = e => { if (e.key === 'Enter') $('#ciFind').click(); };
    if (!p) return;
    const m = $('#ciMsg');
    if ($('#ciGuard')) $('#ciGuard').onchange = e => { S.ci.gid = e.target.value; render(); };
    const endBtn = $('#ciEnd');
    if (endBtn) {
      const og = () => openShift($('#ciGuard') ? $('#ciGuard').value : ME && ME.guard_id);
      endBtn.onclick = () => {
        if (!confirm(t('ciEndAsk'))) return;
        if (!navigator.geolocation) { m.innerHTML = `<div class="msg bad">${esc(t('ciNoGps'))}</div>`; return; }
        m.innerHTML = `<div class="msg">${esc(t('ciGps'))}</div>`; endBtn.disabled = true;
        navigator.geolocation.getCurrentPosition(x => {
          endBtn.disabled = false; const pos = { lat: x.coords.latitude, lng: x.coords.longitude, acc: x.coords.accuracy };
          if (pos.acc > 200) { m.innerHTML = `<div class="msg warn">${esc(t('ciWeak').replace('{a}', Math.round(pos.acc)))}</div>`; return; }
          endNow(og(), pos, m);
        }, err => { endBtn.disabled = false; m.innerHTML = `<div class="msg bad">${esc(err && err.code === 1 ? t('ciDenied') : t('ciNoGps'))}</div>`; }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
      };
      const es = $('#ciEndSim'); if (es) es.onclick = () => { const o = og(), pp = o && postOf(o.postId); if (o && pp) endNow(o, { lat: (pp.lat ?? 33.5) + .0003, lng: (pp.lng ?? 36.3) + .0003, acc: 8 }, m); };
      return;
    }
    go.onclick = () => {
      if (!navigator.geolocation) { m.innerHTML = `<div class="msg bad">${esc(t('ciNoGps'))}</div>`; return; }
      m.innerHTML = `<div class="msg">${esc(t('ciGps'))}</div>`; go.disabled = true;
      navigator.geolocation.getCurrentPosition(x => {
        go.disabled = false; const pos = { lat: x.coords.latitude, lng: x.coords.longitude, acc: x.coords.accuracy };
        if (pos.acc > 200) { m.innerHTML = `<div class="msg warn">${esc(t('ciWeak').replace('{a}', Math.round(pos.acc)))}</div>`; return; }
        ciStep(1); if (navigator.vibrate) navigator.vibrate(15); const dNow = p.lat != null ? distM(pos.lat, pos.lng, p.lat, p.lng) : null, far = dNow != null && dNow > 150;
        m.innerHTML = `${far ? `<div class="msg warn">${esc(t('ciFar').replace('{d}', dNow))}</div>` : `<div class="msg ok">${esc(t('ciLoc'))}</div>`}<p><button class="big" id="ciCam" style="width:100%">${esc(t('ciCam'))}</button></p>`;
        $('#ciCam').onclick = () => $('#ciSelfie').click();
        $('#ciSelfie').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; $('#ciCam').disabled = true; readPhoto(f, ph => { if (!ph) { m.innerHTML = `<div class="msg bad">${esc(t('ciNeedSelfie'))}</div>`; return; } saveCheckin(p, pos, ph); }, 360, .5); };
      }, err => { go.disabled = false; m.innerHTML = `<div class="msg bad">${esc(err && err.code === 1 ? t('ciDenied') : t('ciNoGps'))}</div>`; }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
    };
    if (sim) sim.onclick = () => saveCheckin(p, { lat: (p.lat ?? 33.5) + .0003, lng: (p.lng ?? 36.3) + .0003, acc: 8 }, null);
  }

  /* ---------- shell ---------- */
  /* five hubs instead of eleven menu items; pages inside a hub switch with a segmented bar */
  const HUBS = [['today', ['today']], ['search', ['search']], ['map', ['map']], ['work', ['posts', 'insp', 'inc', 'ops']], ['people', ['guards', 'voice', 'honour']], ['manage', ['entry', 'rep', 'data', 'users']]];
  const HUBL = { work: 'hubWork', people: 'hubPeople', manage: 'hubManage' }, HUBI = { work: 'posts', people: 'guards', manage: 'data' }, LASTIN = {};
  const hubsFor = () => { const tabs = tabsFor(); return HUBS.map(([h, vs]) => [h, vs.filter(v => tabs.includes(v))]).filter(x => x[1].length); };
  const hubOf = v => (HUBS.find(x => x[1].includes(v)) || [])[0];
  const field = () => S.role.t === 'sup' || S.role.t === 'qa';
  const vLabel = v => t(v === 'today' ? (field() ? 'myTasks' : 'tdTab') : v === 'search' ? 'navSearch' : v === 'users' ? 'navUsers' : v === 'more' ? 'navMore' : v === 'ops' && S.role.t === 'qa' ? 'fieldWork' : v);
  const hubLink = ([h, vs]) => { const to = LASTIN[h] && vs.includes(LASTIN[h]) ? LASTIN[h] : vs[0], on = hubOf(S.view) === h, one = vs.length === 1, k = one ? vs[0] : HUBI[h] || h; return `<a href="#/${to}" class="${on ? 'on' : ''}">${ic(k)}<span>${esc(HUBL[h] && !one ? t(HUBL[h]) : vLabel(vs[0]))}</span></a>`; };
  const segBar = () => { const h = hubOf(S.view), vs = (hubsFor().find(x => x[0] === h) || [0, []])[1]; return vs.length > 1 ? `<div class="seg" role="tablist">${vs.map(v => `<a href="#/${v}" role="tab" class="${S.view === v ? 'on' : ''}">${esc(vLabel(v))}</a>`).join('')}</div>` : ''; };
  const ICONS = { search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4', nav_more: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z', plus: 'M12 6v12M6 12h12', phone: 'M5 4h4l2 5-3 2a12 12 0 0 0 5 5l2-3 5 2v4a2 2 0 0 1-2 2A17 17 0 0 1 3 6a2 2 0 0 1 2-2z', cam: 'M4 8h4l2-3h4l2 3h4v11H4zM12 17a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z', alert: 'M12 4l9 16H3zM12 10v4M12 17h.01', help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9.5a2.5 2.5 0 1 1 5 .5c-1 1-2.5 1.5-2.5 3M12 17h.01', chev: 'M15 6l-6 6 6 6', today: 'M12 3l9 8h-3v9h-12v-9h-3zM10 20v-6h4v6', map: 'M12 21s-7-6.2-7-11a7 7 0 1 1 14 0c0 4.8-7 11-7 11zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z', posts: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01', insp: 'M9 4h6l1 2h3v14H5V6h3zM9 13l2 2 4-4', guards: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 4-6 8-6s8 2 8 6', voice: 'M4 5h16v11H9l-5 4z', inc: 'M12 3l10 18H2zM12 10v5M12 18h.01', ops: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', honour: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z', entry: 'M4 4h16v16H4zM12 8v8M8 12h8', rep: 'M5 20V10M12 20V4M19 20v-7', data: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6', users: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2 20c0-3.5 3-5 7-5s7 1.5 7 5M17 11a3 3 0 1 0 0-6M19 15c2 .5 3 2 3 5', more: 'M5 12h.01M12 12h.01M19 12h.01' };
  const ic = k => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONS[k]}"/></svg>`;
  function renderTabbar() {
    const hubs = hubsFor(), tb = $('#tabbar'); tb.hidden = hubs.length < 2 || S.role.t === 'guard'; document.body.classList.toggle('hasbar', !tb.hidden);
    /* supervisors and inspectors on a phone: four fixed places, everything else lives under More */
    const tab = (v, i) => `<a href="#/${v}" class="${S.view === v || (v === 'more' && S.view !== 'today' && S.view !== 'search') ? 'on' : ''}">${ic(i)}<span>${esc(vLabel(v))}</span></a>`;
    tb.innerHTML = field() ? tab('today', 'posts') + tab('search', 'search') + `<button type="button" class="rep" data-act="incident">${ic('plus')}<span>${esc(t('navReport'))}</span></button>` + tab('more', 'nav_more') : hubs.map(hubLink).join('');
  }
  function renderChrome() {
    document.documentElement.lang = lang; document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.title = t('app'); $('#appName').textContent = t('app'); $('#langBtn').textContent = t('lang'); $('#helpBtn').innerHTML = '<b aria-hidden="true">?</b><span>' + esc(t('guide')) + '</span>';
    renderTabbar();
    $('#nav').innerHTML = hubsFor().map(hubLink).join('');
    const tb = $('#themeBtn'); if (tb) tb.innerHTML = document.documentElement.dataset.theme === 'dark' ? '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>' : '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
    const r = S.role, rs = $('#roleSel');
    rs.innerHTML = `<option value="admin">${esc(t('admin'))}</option><option value="entry">${esc(t('r_entry'))}</option>${GP.remote ? '' : `<option value="guard:">${esc(t('tdGuard'))}</option>`}` +
      `<optgroup label="${esc(t('supervisor'))}">${D.sups.slice(0, 40).map(s => `<option value="sup:${s.id}">${esc(nm(s))} · ${esc(gname(s.gov))}</option>`).join('')}</optgroup>` +
      `<optgroup label="${esc(t('client'))}">${D.clients.slice(0, 40).map(c => `<option value="client:${c.id}">${esc(nm(c))}</option>`).join('')}</optgroup>` +
      ((D.inspectors || []).length ? `<optgroup label="${esc(t('qaGroup'))}">${D.inspectors.map(q => `<option value="qa:${q.id}">${esc(aliasOf(q))}</option>`).join('')}</optgroup>` : '');
    rs.value = r.t === 'admin' ? 'admin' : r.t === 'entry' ? 'entry' : r.t === 'guard' ? 'guard:' : r.t + ':' + r.id;
    const sb = $('#sampleBar'); sb.hidden = !D.sample; sb.textContent = t('sample');
    const rem = !!GP.remote;
    $('#who').textContent = rem && ME ? nm(ME) + (ME.owner ? ' · ' + t('r_owner') : '') : ''; $('#who').style.display = rem ? '' : 'none';
    $('#outBtn').hidden = !rem; $('#outBtn').textContent = t('signOut');
    rs.style.display = rem && (!ME || ME.role !== 'admin') ? 'none' : '';
  }
  function afterChange() { calc(); render(); }
  function render() {
    const hash = location.hash.replace(/^#\/?/, '').split('/'); let v = hash[0] || tabsFor()[0] || 'map';
    if (v === 'checkin') { if (hash[1]) S.ci.code = decodeURIComponent(hash[1]); S.view = 'checkin'; }
    else { if (S.role.t === 'guard') { v = 'checkin'; S.view = 'checkin'; } else { if (!tabsFor().includes(v)) v = tabsFor()[0] || 'map'; S.view = v; } }
    renderChrome(); $('#v-login').hidden = true;
    document.body.classList.toggle('lite', S.role.t === 'guard'); { const h = hubOf(S.view); if (h) LASTIN[h] = S.view; }
    const isCi = S.view === 'checkin', isMap = S.view === 'map';
    $('#v-map').hidden = !isMap; $('#v-other').hidden = isMap || isCi; $('#v-checkin').hidden = !isCi;
    $('#top').style.display = isCi ? 'none' : ''; $('#tabbar').style.display = isCi ? 'none' : ''; document.body.classList.toggle('hasbar', !isCi && !$('#tabbar').hidden); $('#sampleBar').style.display = isCi ? 'none' : '';
    if (isMap) { const first = !map; if (first) initMap(); renderSide(); renderLegend(); refreshMap(false); setTimeout(() => { map.invalidateSize(); if (first) refreshMap(true); }, 60); }
    else if (isCi) { $('#v-checkin').innerHTML = viewCheckin(); bindCheckin(); }
    else { const keep = $('#v-other').scrollTop; $('#v-other').innerHTML = segBar() + { posts: viewPosts, insp: viewInsp, guards: viewGuards, inc: viewInc, rep: viewRep, data: viewData, users: viewUsers, today: viewToday, search: viewSearch, more: viewMore, entry: viewEntry, voice: viewVoice, ops: viewOps, honour: viewHonour }[S.view](); $('#v-other').scrollTop = keep; bindOther(); }
    applyHints();
  }
  function bindOther() {
    const cf = $('#csvFile'); if (!cf) return;
    $('#csvText').oninput = e => { S.imp.posts = e.target.value; clearTimeout(bindOther.h); bindOther.h = setTimeout(() => { const pos = e.target.selectionStart; render(); const el = $('#csvText'); el.focus(); el.setSelectionRange(pos, pos); }, 500); };
    $('#gText').oninput = e => { S.imp.guards = e.target.value; };
    $('#uText').oninput = e => { S.imp.upd = e.target.value; clearTimeout(bindOther.u); bindOther.u = setTimeout(() => { const pos = e.target.selectionStart; render(); const el = $('#uText'); el.focus(); el.setSelectionRange(pos, pos); }, 500); };
    $('#uFile').onchange = e => { const f = e.target.files[0]; if (f) f.text().then(x => { S.imp.upd = x; render(); }); };
    cf.onchange = e => { const f = e.target.files[0]; if (f) f.text().then(x => { S.imp.posts = x; render(); }); };
    if ($('#jsonFile')) $('#jsonFile').onchange = e => { const f = e.target.files[0]; if (f) f.text().then(x => { try { const o = JSON.parse(x); if (!o.posts) throw 0; D = GP.replace(o); afterChange(); toast(t('imported')); } catch (err) { toast('Invalid file'); } }); };
    document.querySelectorAll('[name=impMode]').forEach(r => r.onchange = () => { S.imp.mode = r.value; render(); });
  }

  /* ---------- events ---------- */
  document.addEventListener('input', e => {
    const k = e.target.dataset && e.target.dataset.f; if (!k || e.target.type !== 'search') return;
    S.f.q = e.target.value; S.lim = 50; clearTimeout(input.h); input.h = setTimeout(() => { const pos = e.target.selectionStart, inMap = S.view === 'map'; render(); const el = $((inMap ? '#side' : '#v-other') + ' [data-f=q]'); if (el) { el.focus(); el.setSelectionRange(pos, pos); } }, 250);
  });
  function input() { }
  document.addEventListener('change', e => {
    const el = e.target;
    if (el.dataset && el.dataset.f && el.type !== 'search') { S.f[el.dataset.f] = el.value; S.lim = 50; if (el.dataset.f === 'gov') S.f.sup = ''; render(); if (S.view === 'map') refreshMap(true); return; }
    if (el.id === 'avFile') { const g = D.guards.find(x => x.id === el.dataset.id), old = g.photo; readAvatar(el.files[0], ph => { if (!ph) return; g.photo = ph; GP.sync('guards', 'update', g).then(ok => { if (!ok) { g.photo = old; toast(failMsg()); } afterChange(); openGuard(g.id); }); }); return; }
    if (el.id === 'roleSel') { if (GP.remote && (!ME || ME.role !== 'admin')) return; const [tp, id] = el.value.split(':'); S.role = tp === 'admin' ? { t: 'admin' } : { t: tp, id }; if (tp === 'guard' && !S.ci.code) S.ci.code = D.posts[0].code; if (tp === 'guard' || tp === 'sup') location.hash = tp === 'guard' ? '#/checkin' : '#/today'; S.f = { q: '', gov: '', client: '', sup: '', st: '' }; closeDrawer(); render(); if (S.view === 'map') refreshMap(true); }
  });
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-pimg],[data-open],[data-guard],[data-act],[data-close],[data-modal-close],[data-back],[data-sort],[data-more],[data-toggle],[data-lang],[data-out],[data-img],#langBtn,#outBtn,#helpBtn,#themeBtn');
    if (e.target.id === 'modal') return closeModal();
    if (!el) return;
    if (el.id === 'outBtn' || el.hasAttribute('data-out')) { GP.remote.signOut().then(() => { D = null; ME = null; showLogin(); }); return; }
    if (el.id === 'langBtn' || el.hasAttribute('data-lang')) { lang = lang === 'en' ? 'ar' : 'en'; lsSet('gp.lang', lang); if (GP.remote && !D) showLogin(); else render(); if (!$('#drawer').hidden) { const m = $('#drawer h1'); } closeDrawer(); return; }
    if (el.id === 'themeBtn') { const nx = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = nx; try { localStorage.setItem('gp.theme', nx); } catch (e) { /* private mode */ } return renderChrome(); }
    if (el.id === 'helpBtn') return guideModal();
    if (el.dataset.guard) { e.preventDefault(); return openGuard(el.dataset.guard); }
    if (el.dataset.open) { e.preventDefault(); openPost(el.dataset.open); const p = postOf(el.dataset.open); if (S.view === 'map' && p && p.lat != null) map.flyTo([p.lat, p.lng], Math.max(map.getZoom(), 12), { duration: .6 }); return; }
    if (el.dataset.img) return viewImage(el.dataset.img);
    if (el.dataset.pimg) return GP.remote.photo('inspections', el.dataset.pimg).then(p => p ? viewImage(p) : toast(t('loadFail')));
    if (el.hasAttribute('data-back')) return backBtn();
    if (el.hasAttribute('data-close')) { $('#modal').hidden = true; return closeDrawer(); }
    if (el.hasAttribute('data-modal-close')) return closeModal();
    if (el.dataset.sort) { S.sort = { k: el.dataset.sort, d: S.sort.k === el.dataset.sort ? -S.sort.d : 1 }; return render(); }
    if (el.hasAttribute('data-more')) { S.lim += 100; return render(); }
    if (el.dataset.toggle) { const i = D.incidents.find(x => x.id === el.dataset.toggle), old = i.status; i.status = old === 'open' ? 'closed' : 'open'; GP.sync('incidents', 'update', i).then(ok => { if (!ok) { i.status = old; toast(failMsg()); } afterChange(); }); return; }
    const a = el.dataset.act, id = el.dataset.id;
    if (a === 'note') return noteForm(id, el.dataset.g);
    if (a === 'concern') return concernForm();
    if (a === 'verify') return verifyForm(id);
    if (a === 'mission') return missionForm(id, el.dataset.reason);
    if (a === 'audit') return auditForm(id, el.dataset.post);
    if (a === 'person') return personForm(el.dataset.kind);
    if (a === 'editG') return editGuardForm(id);
    if (a === 'addPost') return addPostForm();
    if (a === 'guide') return guideModal();
    if (a === 'flagG') { const g = D.guards.find(x => x.id === id), k = el.dataset.k; g[k] = !g[k]; GP.sync('guards', 'update', g).then(ok => { if (!ok) { g[k] = !g[k]; toast(failMsg()); } afterChange(); openGuard(id); }); return; }
    if (a === 'smode') { S.srch.m = id; return render(); }
    if (a === 'inspect') return inspectForm(id);
    if (a === 'auditNext') { const m = (D.missions || []).filter(x => x.inspector === meId() && x.status === 'open').sort((x, y) => (x.due || '').localeCompare(y.due || ''))[0]; return m ? auditForm(m.id, m.postId) : undefined; }
    if (a === 'inspectNext') { const n = dueList()[0]; return n ? inspectForm(n.id) : undefined; }
    if (a === 'tips') { for (const k in SEEN) delete SEEN[k]; lsSet('gp.seen', '{}'); applyHints(); return toast('✓'); }
    if (a === 'incident') return incidentForm(id);
    if (a === 'zoom') { const p = postOf(id); location.hash = '#/map'; setTimeout(() => { map.flyTo([p.lat, p.lng], 15, { duration: .6 }); }, 120); return; }
    if (a === 'link') { const u = location.origin + location.pathname + '#/checkin/' + encodeURIComponent(postOf(id).code); (navigator.clipboard ? navigator.clipboard.writeText(u) : Promise.reject()).then(() => toast(t('copied')), () => linkModal(u)); return; }
    if (a === 'print') return printClient($('#repClient').value);
    if (a === 'tmpl') return download('posts-template.csv', 'code,name,client,governorate,lat,lng,guards_per_shift,shifts,supervisor,contract_end\nDAM-001,Example site,Example client,Damascus,33.5138,36.2765,1,06-18;18-06,Supervisor name,2027-06-30\n');
    if (a === 'import') {
      const res = analysePosts(S.imp.posts, S.imp.mode === 'replace' ? [] : D.posts.map(p => p.code));
      if (GP.remote) { importPostsRemote(res).then(miss => { if (miss < 0) return toast(failMsg()); S.imp.posts = ''; render(); toast(t('imported') + ': ' + res.ok.length + (miss ? ' · ' + miss + ' ' + t('unassigned') : '')); }); return; }
      importPosts(res, S.imp.mode); S.imp.posts = ''; render(); toast(t('imported') + ': ' + res.ok.length); return; }
    if (a === 'updPosts') { const u = analyseUpdates(S.imp.upd); applyUpdates(u).then(n => { if (n < 0) { render(); return toast(failMsg() + ' (' + (-1 - n) + '/' + u.list.length + ')'); } S.imp.upd = ''; render(); toast(t('updDone') + ': ' + n); }); return; }
    if (a === 'importG') { importGuards(S.imp.guards).then(n => { S.imp.guards = ''; render(); toast(t('imported') + ': ' + n); }); return; }
    if (a === 'newUser') return userForm();
    if (a === 'roleUser') return roleForm(id);
    if (a === 'bulkSup') return bulkSupForm();
    if (a === 'giveAcc') { const g = D.guards.find(x => x.id === id); return g ? userForm('guard', nm(g), g.phone, g.id) : null; }
    if (a === 'pplF') { PPL.f = el.dataset.k; PPL.n = 50; return drawPeople(); }
    if (a === 'pplMore') { PPL.n += 100; return drawPeople(); }
    if (a === 'resetPw') { const u = (D.profiles || []).find(x => x.id === id); return pwForm(id, u ? u.name : ''); }
    if (a === 'rmUser') { const u = (D.profiles || []).find(x => x.id === id); ask(t('removeAsk'), u ? u.name : '', t('remove'), true).then(yes => { if (yes) GP.remote.api('DELETE', { id: id }).then(r => { if (r.error) return toast(r.error); toast(t('removed')); reloadRemote(); }); }); return; }
    if (a === 'expJson') return download('post-command-backup.json', JSON.stringify(D), 'application/json');
    if (a === 'expCsv') return download('posts.csv', 'code,name,client,governorate,lat,lng,guards_per_shift,shifts,supervisor,contract_end\n' + D.posts.map(p => [p.code, nm(p), nm(cliOf(p.client)), GOV[p.gov] ? GOV[p.gov].en : '', p.lat ?? '', p.lng ?? '', p.shifts[0].n, p.shifts.map(s => s.s + '-' + s.e).join(';'), nm(supOf(p.sup)), p.contractEnd || ''].map(csvCell).join(',')).join('\n'));
    if (a === 'reset') { ask(t('resetAsk'), t('resetWarn'), t('reset'), true).then(yes => { if (yes) { D = GP.reset(); afterChange(); } }); return; }
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (!$('#modal').hidden) closeModal(); else closeDrawer(); } });
  window.addEventListener('hashchange', () => { $('#drawer').hidden = true; $('#modal').hidden = true; NAV = []; ovl = false; render(); if (S.view === 'map') refreshMap(false); });
  $('#side').addEventListener('click', () => { });

  /* ---------- v2: field notes, ranks, tiers, honour board, covert team ---------- */
  const meId = () => GP.remote ? ME.id : ({ admin: 'admin', guard: 'guard' }[S.role.t] || S.role.id);
  const kindKey = k => ({ praise: 'k_praise', concern: 'k_concern', observation: 'k_obs' }[k]);
  const kindCls = k => k === 'praise' ? 'ok' : k === 'concern' ? 'bad' : 'warn';
  const ntText = n => n['text_' + lang] || n.text_en || n.text_ar || n.text || '';
  const insOf = id => (D.inspectors || []).find(x => x.id === id);
  const aliasOf = q => q ? (q['alias_' + lang] || q.alias || q.alias_en || q.name_en || q.name || '—') : '—';
  const isCovertBy = id => !!insOf(id) || (D.profiles || []).some(x => x.id === id && x.role === 'inspector');
  const isMgmtBy = id => id === 'admin' || (D.profiles || []).some(x => x.id === id && x.role === 'admin');
  const lockIcon = '<i class="lock" aria-hidden="true"></i>';
  function visNotes() {
    const r = S.role.t, ids = new Set(scoped().map(p => p.id));
    return (D.notes || []).filter(n => postOf(n.postId) && (r === 'admin' || (r === 'sup' && ids.has(n.postId) && n.vis === 'all') || (r === 'qa' && n.by === meId())));
  }
  let NC = { k: '', m: {} };
  function notesByGuard() {
    const k = S.role.t + (S.role.id || '') + '|' + (D.notes || []).length + '|' + D.checkins.length;
    if (NC.k !== k) { const m = {}; visNotes().forEach(n => { if (n.guardId) (m[n.guardId] ||= []).push(n); }); NC = { k, m }; }
    return NC.m;
  }
  function gstat(g) {
    const nn = notesByGuard()[g.id] || [];
    return { ck: (IX.ck[g.id] || []).filter(c => c.ok).length, praise: nn.filter(n => n.kind === 'praise').length, concern: nn.filter(n => n.kind === 'concern' && (isMgmtBy(n.by) || isCovertBy(n.by))).length };
  }
  const cleanDays = id => { const i = (IX.inc[id] || [])[0]; return i ? Math.floor((Date.now() - i.ts) / DAY) : null; };
  const standing = k => Math.round(.4 * k.insp + .4 * (k.avg || 0) + .2 * (100 - (k.n ? k.bad / k.n * 100 : 0)));

  function readAvatar(file, cb) {
    if (!file) return cb(null);
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => { const k = Math.min(img.width, img.height), c = document.createElement('canvas'); c.width = c.height = 144; c.getContext('2d').drawImage(img, (img.width - k) / 2, (img.height - k) / 2, k, k, 0, 0, 144, 144); URL.revokeObjectURL(url); cb(c.toDataURL('image/jpeg', .7)); };
    img.onerror = () => cb(null); img.src = url;
  }
  const initials = g => (nm(g).trim().split(/\s+/).slice(0, 2).map(x => x[0]).join('') || '·');
  const avatar = (g, sz) => `<span class="av" style="width:${sz}px;height:${sz}px;font-size:${Math.round(sz / 2.6)}px">${safeImg(g.photo) ? `<img src="${safeImg(g.photo)}" alt="">` : esc(initials(g))}</span>`;

  /* who wrote it */
  function authorOf(n) {
    if (n.by === 'admin') return { name: t('fromMgmt') };
    if (n.by === 'guard') return { name: t('fromGuard') };
    const q = insOf(n.by);
    if (q) return { name: S.role.t === 'admin' || S.role.t === 'qa' ? aliasOf(q) : t('covert'), cv: true };
    const pf = (D.profiles || []).find(x => x.id === n.by);
    if (pf) return { name: pf.role === 'guard' ? t('fromGuard') + ' · ' + pf.name : pf.role === 'admin' ? t('fromMgmt') : nm(pf) };
    const so = supOf(n.by); return { name: so ? nm(so) : t('fromMgmt') };
  }
  function noteCard(x) {
    const p = postOf(x.postId), g = x.guardId ? D.guards.find(q => q.id === x.guardId) : null, a = x.insp != null ? { name: nm(personOf(x.by)) } : authorOf(x);
    return `<article class="note k-${x.kind}"><div class="nh"><span class="chip ${kindCls(x.kind)}">${esc(t(kindKey(x.kind)))}</span><a href="#" data-open="${p.id}">${esc(p.code)} · ${esc(nm(p))}</a>${g ? ` · <a href="#" data-guard="${g.id}">${esc(nm(g))}</a>` : ''}<span class="sp"></span>${x.vis === 'mgmt' && S.role.t === 'admin' ? `<span class="chip dark">${lockIcon}${esc(t('mgmtOnly'))}</span>` : ''}${a.cv && S.role.t === 'admin' ? `<span class="chip red">${esc(t('covert'))}</span>` : ''}</div>
      <p>${esc(x.text)}</p><div class="nh" style="margin:6px 0 0"><span>${esc(a.name)}</span><span>·</span><span>${fmtD(x.ts)}</span>${x.insp != null ? `<span>·</span><span>${esc(t('fromInsp'))} ${x.insp}/100</span>` : ''}</div></article>`;
  }
  function viewVoice() {
    const ids = new Set(scoped().map(p => p.id)), k = S.f.kind || '';
    let items = visNotes().map(n => ({ ts: n.ts, kind: n.kind, postId: n.postId, guardId: n.guardId, text: ntText(n), by: n.by, vis: n.vis }));
    D.inspections.forEach(i => { if (i.note && ids.has(i.postId) && S.role.t !== 'qa') items.push({ ts: i.ts, kind: 'observation', postId: i.postId, text: i.note, by: i.by, vis: 'all', insp: i.score }); });
    items = items.filter(x => postOf(x.postId) && (!k || x.kind === k) && (!S.f.gov || postOf(x.postId).gov === S.f.gov)).sort((a, b) => b.ts - a.ts);
    const ops = (arr, v) => arr.map(o => `<option value="${esc(o[0])}"${o[0] === v ? ' selected' : ''}>${esc(o[1])}</option>`).join('');
    return `<div class="wrap"><div class="hero"><div class="row"><div><h1>${esc(t('voice'))}</h1><p>${esc(t('voiceSub'))}</p></div><span class="sp"></span>${S.role.t !== 'client' ? `<button data-act="note">${esc(t('addNote'))}</button>` : ''}</div></div>
      <div class="row" style="margin-bottom:12px"><select data-f="kind" style="width:auto"><option value="">${esc(t('allKinds'))}</option>${ops(['praise', 'observation', 'concern'].map(x => [x, t(kindKey(x))]), k)}</select>
        <select data-f="gov" style="width:auto"><option value="">${esc(t('allGov'))}</option>${ops(GP.GOVS.map(g => [g.id, g[lang]]), S.f.gov)}</select><span class="mut">${items.length}</span></div>
      <div class="feed">${items.length ? items.slice(0, S.lim).map(noteCard).join('') : `<p class="mut">${esc(t('noNotes'))}</p>`}${items.length > S.lim ? `<button class="ghost" data-more>${esc(t('more'))}</button>` : ''}</div></div>`;
  }
  const notesSec = id => { const l = visNotes().filter(n => n.postId === id).sort((a, b) => b.ts - a.ts).slice(0, 4); return l.length ? `<div class="sec"><h3>${esc(t('voice'))}</h3>${l.map(n => noteCard({ ts: n.ts, kind: n.kind, postId: n.postId, guardId: n.guardId, text: ntText(n), by: n.by, vis: n.vis })).join('')}</div>` : ''; };

  /* honour board */
  function viewHonour() {
    const P = scoped(), ids = new Set(P.map(p => p.id)), adm = S.role.t === 'admin';
    const G = D.guards.filter(g => ids.has(g.postId)).map(g => ({ g, p: gstat(g) })).sort((a, b) => b.p.ck - a.p.ck || b.p.praise - a.p.praise);
    const clean = P.filter(p => { const d = cleanDays(p.id); return d == null || d >= 30; }).length;
    const topP = P.filter(p => ST[p.id].score != null).sort((a, b) => ST[b.id].score - ST[a.id].score || (cleanDays(b.id) ?? 999) - (cleanDays(a.id) ?? 999)).slice(0, 10);
    const sups = D.sups.map(s => { const k = stats(D.posts.filter(p => p.sup === s.id)); return { s, k, v: standing(k) }; }).filter(x => x.k.n && (adm || x.s.id === S.role.id)).sort((a, b) => b.v - a.v);
    const pos = i => `<span class="pos ${i < 3 ? 'p' + (i + 1) : ''}">${i + 1}</span>`;
    return `<div class="wrap"><div class="hero"><h1>${esc(t('honour'))}</h1><p>${esc(t('honourSub'))}</p></div>
      <div class="kpis">${[[t('cleanDays') + ' 30+', clean]].map(([l, v]) => `<div class="card kpi"><b>${v}</b><span>${esc(T[lang][l] != null ? t(l) : l)}</span></div>`).join('')}</div>
      <div class="board" style="margin-top:14px">
      <div><h2 style="margin-top:0">${esc(t('postLeague'))}</h2><div class="tscroll"><table><thead><tr><th>${esc(t('pos'))}</th><th>${esc(t('post'))}</th><th>${esc(t('score'))}</th><th>${esc(t('cleanDays'))}</th></tr></thead><tbody>
        ${topP.map((p, i) => `<tr data-open="${p.id}"><td>${pos(i)}</td><td>${esc(p.code)} · ${esc(nm(p))}</td><td>${ST[p.id].score}</td><td>${cleanDays(p.id) ?? '—'}</td></tr>`).join('')}</tbody></table></div></div>
      ${noG() ? '' : `<div><h2 style="margin-top:0">${esc(t('guardLeague'))}</h2><div class="tscroll"><table><thead><tr><th>${esc(t('pos'))}</th><th>${esc(t('name'))}</th><th>${esc(t('s_ck'))}</th><th>${esc(t('s_praise'))}</th></tr></thead><tbody>
        ${G.slice(0, 10).map((x, i) => `<tr data-guard="${x.g.id}"><td>${pos(i)}</td><td><span class="row" style="flex-wrap:nowrap">${avatar(x.g, 28)}${esc(nm(x.g))}</span></td><td>${x.p.ck}</td><td>${x.p.praise}</td></tr>`).join('')}</tbody></table></div></div>`}
      ${S.role.t === 'client' ? '' : `<div><h2 style="margin-top:0">${esc(adm ? t('supLeague') : t('myStanding'))}</h2><div class="tscroll"><table><thead><tr><th>${esc(t('pos'))}</th><th>${esc(t('sup'))}</th><th>${esc(t('k_posts'))}</th><th>${esc(t('standing'))}</th></tr></thead><tbody>
        ${sups.slice(0, adm ? 15 : 1).map((x, i) => `<tr class="${x.s.id === S.role.id ? 'me' : ''}"><td>${pos(i)}</td><td>${esc(nm(x.s))}<div class="mut">${esc(gname(x.s.gov))}</div></td><td>${x.k.n}</td><td><div class="row">${bar(x.v)}<b>${x.v}</b></div></td></tr>`).join('')}</tbody></table></div></div>`}
      </div></div>`;
  }

  /* guard profile with the figure */
  function openGuard(id) {
    const g = D.guards.find(x => x.id === id); if (!g) return;
    navPush('g' + id, () => openGuard(id));
    const p = postOf(g.postId), P = gstat(g), nn = (notesByGuard()[g.id] || []).slice().sort((a, b) => b.ts - a.ts);
    $('#drawer').hidden = false;
    const adm = S.role.t === 'admin';
        const flag = (k, on, a, b2) => adm ? ` <button class="sm ghost" data-act="flagG" data-id="${g.id}" data-k="${k}">${esc(t(on ? a : b2))}</button>` : '';
    const badges = [[g.trained, 'trained', 'trained', 'setTrained', '🎓'], [g.licensed, 'licensed', 'licensed', 'setLicensed', '🪪']];
    setDrawer(`<div class="dh"><div><h1>${esc(nm(g))}</h1><div class="mut">${p ? `<a href="#" data-open="${p.id}">${esc(p.code)} · ${esc(nm(p))}</a>` : ''}</div></div><button class="x" data-close aria-label="${esc(t('close'))}">✕</button></div>
      <div class="hero2 gh">
        <div class="avbig">${safeImg(g.photo) ? `<img src="${safeImg(g.photo)}" alt="">` : `<b>${esc(initials(g))}</b>`}</div>
        <div class="hi" style="align-items:center;text-align:center;width:100%">
          
                    </div>
        ${adm || S.role.t === 'entry' ? `<label class="ghost bt" style="cursor:pointer;margin-top:4px">${esc(t(g.photo ? 'changePhoto' : 'addPhoto'))}<input type="file" id="avFile" data-id="${g.id}" accept="image/*" style="display:none"></label>` : ''}
      </div>
      <div class="acts">${S.role.t !== 'client' ? `<button data-act="note" data-id="${g.postId}" data-g="${g.id}">${esc(t('addNote'))}</button>` : ''}${g.phone ? `<a class="bt ghost" href="tel:${esc(g.phone)}"><span dir="ltr">${esc(g.phone)}</span></a>` : ''}</div>
      <div class="stats"><div class="stat"><b>${P.ck}</b><span>${esc(t('s_ck'))}</span></div><div class="stat"><b>${P.praise}</b><span>${esc(t('s_praise'))}</span></div><div class="stat"><b>${P.concern}</b><span>${esc(t('s_concern'))}</span></div></div>
      <div class="sec"><h3>${esc(t('emergency'))}</h3>${noEm(g) ? `<div class="warnbox">${esc(t('emMissing'))}${S.role.t === 'admin' || S.role.t === 'entry' ? ` <a href="#" data-act="editG" data-id="${g.id}">${esc(t('editGuard'))}</a>` : ''}</div>` : `<a class="pp" href="tel:${esc(g.emPhone)}"><span><b>${esc(g.emName)}</b><small>${esc(g.emRel || '')} · <span dir="ltr">${esc(g.emPhone)}</span></small></span></a>`}</div>
      ${S.role.t === 'client' ? '' : `<div class="sec"><h3>${esc(t('moreInfo'))}</h3><div class="ptl">${[['phone2', g.phone2 ? `<span dir="ltr">${esc(g.phone2)}</span>` : ''], ['area', esc(g.area || '')], ['startDate', g.start || ''], ['salary', canPay() && g.salary != null ? `<span dir="ltr">${esc(Number(g.salary).toLocaleString('en'))} ${esc(g.cur || 'USD')}</span>` : ''], ['gstatus', esc(t('gs_' + (g.status || 'active')))], ['skills', esc(g.skills || '')]].filter(x => x[1]).map(x => `<div class="pl"><span>${esc(t(x[0]))}</span><b style="color:var(--ink)">${x[1]}</b></div>`).join('')}</div></div>`}
      <div class="sec"><h3>${esc(t('trained'))} · ${esc(t('licensed'))}</h3><div class="quests">${badges.map(b => `<div class="q ${b[0] ? 'y' : ''}"><span>${b[0] ? '✓' : ''}</span><div style="flex:1">${esc(t(b[1]))}</div>${flag(b[2], b[0], 'revoke', b[3])}</div>`).join('')}</div></div>
      <div class="sec"><h3>${esc(t('shiftN'))}</h3><div class="instr">${g.shift + 1}</div></div>
      ${S.role.t === 'admin' || S.role.t === 'sup' ? `<div class="sec"><h3>${esc(t('recentCk'))}</h3><div id="gCk" class="mut">${esc(t('loading'))}</div></div>` : ''}
      <div class="sec"><h3>${esc(t('notesAbout'))}</h3>
        ${nn.length ? nn.slice(0, 8).map(n => noteCard({ ts: n.ts, kind: n.kind, postId: n.postId, guardId: n.guardId, text: ntText(n), by: n.by, vis: n.vis })).join('') : `<p class="mut">${esc(t('noNotes'))}</p>`}</div>`);
    showGuardCheckins(g);
  }

  /* recent check-ins with the selfie (fetched only when a guard is opened) */
  function showGuardCheckins(g) {
    const box = $('#gCk'); if (!box) return;
    const draw = list => { if ($('#gCk') !== box) return; box.className = ''; box.innerHTML = list.length ? list.map(c => `<div class="hr">${safeImg(c.photo) ? `<button type="button" class="av" style="width:40px;height:40px;border:0;padding:0" data-img="${safeImg(c.photo)}"><img src="${safeImg(c.photo)}" alt=""></button>` : ''}<span>${fmtD(c.ts)} · <span dir="ltr">${fmtT(c.ts)}${c.endTs ? ' → ' + fmtT(c.endTs) + ' (' + hrsTxt(c.endTs - c.ts) + ' ' + esc(t('hShort')) + ')' : ''}</span>${c.endTs ? (c.endAuto ? ` <span class="chip warn">${esc(t('shAuto'))}</span>` : c.endOk === false ? ` <span class="chip warn">${esc(t('offsite'))}</span>` : '') : ` <span class="chip">${esc(t('shRunning'))}</span>`}${c.late || c.endLate ? ` <span class="chip warn">${esc(t('sentLate'))}</span>` : ''}</span><span class="chip ${c.ok ? 'ok' : 'warn'}">${c.dist == null ? esc(t('ciNoPin')) : c.dist + ' m'}</span></div>`).join('') : `<p class="mut">${esc(t('none'))}</p>`; };
    if (GP.remote) GP.remote.checkinPhotos(g.id).then(draw); else draw((IX.ck[g.id] || []).slice().sort((a, b) => b.ts - a.ts).slice(0, 5).map(c => ({ ts: c.ts, ok: c.ok, dist: c.dist == null && c.lat != null ? null : c.dist, photo: null, endTs: c.endTs, endOk: c.endOk, endAuto: c.endAuto, late: c.late, endLate: c.endLate })));
  }

  /* covert team (management) and my missions (hidden inspector) */
  function nearestIns(a) { const ins = IX.ins[a.postId] || []; let b = null; ins.forEach(i => { if (!b || Math.abs(i.ts - a.ts) < Math.abs(b.ts - a.ts)) b = i; }); return b; }
  function fairness() {
    const out = {};
    (D.audits || []).forEach(a => { const p = postOf(a.postId), i = p && p.sup ? nearestIns(a) : null; if (!i) return; const o = out[p.sup] || (out[p.sup] = { s: [], c: [], unfair: 0, posts: new Set() }); o.s.push(i.score); o.c.push(a.score); if (a.fairness === 'unfair') o.unfair++; o.posts.add(p.id); });
    Object.values(out).forEach(o => { o.n = o.c.length; o.avgS = avg(o.s); o.avgC = avg(o.c); o.gap = o.avgS - o.avgC; o.flag = o.gap >= 12 || o.unfair >= 2; });
    return out;
  }
  function suggestions(F) {
    const open = new Set((D.missions || []).filter(m => m.status === 'open').map(m => m.postId)), last = {}, seen = new Set(), out = [];
    (D.audits || []).forEach(a => { if (!last[a.postId] || a.ts > last[a.postId]) last[a.postId] = a.ts; });
    const recent = id => last[id] > Date.now() - 21 * DAY, add = (p, why, reason) => { if (!seen.has(p.id) && !open.has(p.id) && !recent(p.id)) { seen.add(p.id); out.push({ p, why, reason }); } };
    D.posts.forEach(p => { if ((IX.inc[p.id] || []).some(x => x.status === 'open' && x.sev === 'high')) add(p, 'sg_incident', 'incident'); });
    Object.keys(F).filter(k => F[k].flag).forEach(sid => { const mine = D.posts.filter(p => p.sup === sid && !F[sid].posts.has(p.id)); if (mine[0]) add(mine[0], 'sg_bias', 'bias'); });
    return out.slice(0, 8);
  }
  const reasonChip = r => `<span class="chip">${esc(t('rs_' + r))}</span>`;
  function viewOps() {
    if (S.role.t === 'qa') return viewMyMissions();
    const insps = D.inspectors || [], F = fairness(), sg = suggestions(F), ms = (D.missions || []).slice().sort((a, b) => (a.status === 'open' ? 0 : 1) - (b.status === 'open' ? 0 : 1) || b.ts - a.ts);
    const aud = (D.audits || []).slice().sort((a, b) => b.ts - a.ts).slice(0, 15), frows = Object.keys(F).map(sid => ({ s: supOf(sid), f: F[sid] })).filter(x => x.s).sort((a, b) => b.f.gap - a.f.gap);
    return `<div class="wrap"><div class="hero"><div class="row"><div><h1>${lockIcon} ${esc(t('ops'))}</h1><p>${esc(t('opsNote'))}</p></div><span class="sp"></span><button data-act="mission">${esc(t('dispatch'))}</button><button class="ghost" data-act="person" data-kind="qa">${esc(t('addPerson'))}</button></div></div>
      <h2>${esc(t('suggested'))}</h2>${sg.length ? sg.map(x => `<div class="card mission" style="margin-bottom:8px"><div><b>${esc(x.p.code)} · ${esc(nm(x.p))}</b><div class="mut">${esc(gname(x.p.gov))} · ${esc(t(x.why))}</div></div><span class="sp"></span><button class="sm" data-act="mission" data-id="${x.p.id}" data-reason="${x.reason}">${esc(t('dispatch'))}</button></div>`).join('') : `<p class="mut">${esc(t('sg_none'))}</p>`}
      <h2>${esc(t('fairRadar'))}</h2><p class="mut">${esc(t('fairHelp'))}</p>
      <div class="tscroll"><table><thead><tr><th>${esc(t('sup'))}</th><th>${esc(t('audits'))}</th><th>${esc(t('supScore'))}</th><th>${esc(t('covertScore'))}</th><th>${esc(t('gap'))}</th><th>${esc(t('unfairN'))}</th><th></th></tr></thead><tbody>
      ${frows.map(({ s, f }) => `<tr><td>${esc(nm(s))}<div class="mut">${esc(gname(s.gov))}</div></td><td>${f.n}</td><td>${f.avgS}</td><td>${f.avgC}</td><td><b dir="ltr">${f.gap > 0 ? '+' : ''}${f.gap}</b></td><td>${f.unfair}</td><td><span class="chip ${f.flag ? 'bad' : 'ok'}">${esc(t(f.flag ? 'flagReview' : 'flagOk'))}</span></td></tr>`).join('') || `<tr><td colspan="7" class="mut">${esc(t('none'))}</td></tr>`}</tbody></table></div>
      <h2>${esc(t('missionsH'))}</h2><div class="tscroll"><table><thead><tr><th>${esc(t('post'))}</th><th>${esc(t('assign'))}</th><th>${esc(t('reason'))}</th><th>${esc(t('dueBy'))}</th><th>${esc(t('status'))}</th></tr></thead><tbody>
      ${ms.slice(0, 20).map(m => { const p = postOf(m.postId); return p ? `<tr data-open="${p.id}"><td>${esc(p.code)} · ${esc(nm(p))}</td><td>${esc(aliasOf(insOf(m.inspector)))}</td><td>${reasonChip(m.reason)}</td><td>${esc(m.due || '—')}</td><td><span class="chip ${m.status === 'open' ? 'warn' : 'ok'}">${esc(t(m.status === 'open' ? 'mOpen' : 'mDone'))}</span></td></tr>` : ''; }).join('') || `<tr><td colspan="5" class="mut">${esc(t('none'))}</td></tr>`}</tbody></table></div>
      <h2>${esc(t('audits'))}</h2><div class="tscroll"><table><thead><tr><th>${esc(t('date'))}</th><th>${esc(t('post'))}</th><th>${esc(t('assign'))}</th><th>${esc(t('covertScore'))}</th><th>${esc(t('supScore'))}</th><th>${esc(t('fairQ'))}</th></tr></thead><tbody>
      ${aud.map(a => { const p = postOf(a.postId), i = nearestIns(a); return p ? `<tr data-open="${p.id}"><td>${fmtD(a.ts)}</td><td>${esc(p.code)}</td><td>${esc(aliasOf(insOf(a.inspector)))}</td><td><b>${a.score}</b></td><td>${i ? i.score : '—'}</td><td><span class="chip ${a.fairness === 'unfair' ? 'bad' : a.fairness === 'mixed' ? 'warn' : 'ok'}">${esc(t(a.fairness))}</span>${a.verdict ? ` <span class="chip ${vCls(a.verdict)}">${esc(t('v_' + a.verdict))}</span>` : ''}</td></tr>` : ''; }).join('') || `<tr><td colspan="6" class="mut">${esc(t('none'))}</td></tr>`}</tbody></table></div>
      <h2>${esc(t('verifs'))}</h2><div class="tscroll"><table><thead><tr><th>${esc(t('date'))}</th><th>${esc(t('post'))}</th><th>${esc(t('assign'))}</th><th>${esc(t('desc'))}</th><th>${esc(t('verdict'))}</th></tr></thead><tbody>
      ${(D.verifs || []).slice().sort((a, b) => b.ts - a.ts).slice(0, 15).map(v => { const p = postOf(v.postId), i = D.incidents.find(x => x.id === v.refId); return p ? `<tr data-open="${p.id}"><td>${fmtD(v.ts)}</td><td>${esc(p.code)}</td><td>${esc(aliasOf(insOf(v.inspector)))}</td><td>${i ? esc(incType(i.type)) + ': ' + esc(i['text_' + lang] || i.text) : ''}${v['note_' + lang] || v.note ? `<div class="mut">${esc(v['note_' + lang] || v.note)}</div>` : ''}</td><td><span class="chip ${vCls(v.verdict)}">${esc(t('v_' + v.verdict))}</span></td></tr>` : ''; }).join('') || `<tr><td colspan="5" class="mut">${esc(t('none'))}</td></tr>`}</tbody></table></div>
      <h2>${esc(t('inspectorsH'))}</h2><div class="tscroll"><table><thead><tr><th>${esc(t('alias'))}</th><th>${esc(t('realName'))}</th><th>${esc(t('audits'))}</th><th>${esc(t('mOpen'))}</th></tr></thead><tbody>
      ${insps.map(q => `<tr><td><b>${esc(aliasOf(q))}</b></td><td>${esc(nm(q))}</td><td>${(D.audits || []).filter(a => a.inspector === q.id).length}</td><td>${(D.missions || []).filter(m => m.inspector === q.id && m.status === 'open').length}</td></tr>`).join('') || `<tr><td colspan="4" class="mut">${esc(t('noInspectors'))}</td></tr>`}</tbody></table></div></div>`;
  }
  function viewMyMissions() {
    const me = meId(), open = (D.missions || []).filter(m => m.inspector === me && m.status === 'open').sort((a, b) => (a.due || '').localeCompare(b.due || ''));
    const done = (D.audits || []).filter(a => a.inspector === me).sort((a, b) => b.ts - a.ts).slice(0, 15);
    const mineV = new Set((D.verifs || []).filter(v => v.inspector === me).map(v => v.refId)), toV = D.incidents.filter(i => i.status === 'open' && !mineV.has(i.id) && postOf(i.postId)).sort((a, b) => (b.sev === 'high') - (a.sev === 'high') || b.ts - a.ts).slice(0, 12);
    const mineAud = (D.audits || []).filter(a => a.inspector === me).length, mineVer = (D.verifs || []).filter(v => v.inspector === me).length;
    const stat = (n, k) => `<div class="stat"><b>${n}</b><span>${esc(t(k))}</span></div>`;
    const card = (inner, btns) => `<div class="mc"><div class="mi">${inner}</div><div class="mb">${btns}</div></div>`;
    return `<div class="wrap fw"><div class="hero2"><div class="hi" style="gap:6px"><h1 style="margin:0;font-size:22px">${lockIcon} ${esc(t('fieldWork'))}</h1><small>${esc(t('coverHint'))}</small></div></div>
      <div class="stats">${stat(open.length, 'fw_open')}${stat(mineAud, 'fw_reports')}${stat(mineVer, 'fw_verified')}</div>
      <div class="acts"><button data-act="note">${esc(t('privNote'))}</button></div>
      <h2>${esc(t('fw_missions'))}</h2>
      ${open.length ? open.map(m => { const p = postOf(m.postId); return p ? card(`<b>${esc(p.code)} · ${esc(nm(p))}</b><div class="mut">${esc(gname(p.gov))} · ${esc(t('dueBy'))} ${esc(m.due || '—')}</div><div style="margin-top:6px">${reasonChip(m.reason)}${m.note ? ` <span class="mut">${esc(m.note)}</span>` : ''}</div>`, `${p.lat != null ? `<a class="bt ghost" target="_blank" rel="noopener" href="https://www.google.com/maps?q=${p.lat},${p.lng}">${esc(t('openMaps'))}</a>` : ''}<button data-act="audit" data-id="${m.id}" data-post="${p.id}">${esc(t('fileReport'))}</button>`) : ''; }).join('') : `<p class="mut">${esc(t('noMissions'))}</p>`}
      <h2>${esc(t('verifyH'))}</h2>${toV.length ? toV.map(i => { const p = postOf(i.postId); return card(`<div class="row"><b>${esc(p.code)} · ${esc(nm(p))}</b><span class="sp"></span><span class="chip ${i.sev === 'high' ? 'bad' : i.sev === 'med' ? 'warn' : ''}">${esc(t(i.sev))}</span></div><div class="mut">${esc(gname(p.gov))} · ${esc(incType(i.type))} · ${fmtD(i.ts)}</div><div style="margin-top:6px">${esc(i['text_' + lang] || i.text)}</div>`, `<button data-act="verify" data-id="${i.id}">${esc(t('verify'))}</button>`); }).join('') : `<p class="mut">${esc(t('noToVerify'))}</p>`}
      <h2>${esc(t('audits'))}</h2>${done.length ? done.map(a => `<div class="hr"><span>${fmtD(a.ts)}</span><span>${esc((postOf(a.postId) || {}).code || '')}</span><b>${a.score}</b></div>`).join('') : `<p class="mut">${esc(t('none'))}</p>`}</div>`;
  }

  /* forms */
  const guardSel = pid => `<option value="">${esc(t('noOne'))}</option>` + D.guards.filter(g => g.postId === pid).map(g => `<option value="${g.id}">${esc(nm(g))} · ${esc(t('shiftN'))} ${g.shift + 1}</option>`).join('');
  function noteForm(pid, gid) {
    const role = S.role.t, fixed = role === 'sup' ? 'all' : role === 'qa' ? 'mgmt' : null, first = pid || (scoped()[0] || {}).id;
    modal(`<div class="mh"><h1>${esc(t(role === 'qa' ? 'privNote' : 'addNote'))}</h1><button type="button" class="x" data-modal-close aria-label="${esc(t('cancel'))}">✕</button></div><form id="fNote" class="sform"><div class="fcard"><div class="field"><label>${esc(t('pickPost'))}</label>${postSelect(first)}</div>
      <div class="field"><label>${esc(t('aboutGuard'))}</label><select name="guard">${guardSel(first)}</select></div>
      <div class="field"><label>${esc(t('type'))}</label><div class="fl-tiles kind">${['praise', 'observation', 'concern'].map((k, i) => `<label><input type="radio" name="kind" value="${k}"${i === 1 ? ' checked' : ''}><span>${esc(t(kindKey(k)))}</span></label>`).join('')}</div></div><div class="fgrid">
      ${fixed ? '' : `<div class="field"><label>${esc(t('visLbl'))}</label><select name="vis"><option value="mgmt">${esc(t('visMgmt'))}</option><option value="all">${esc(t('visAll'))}</option></select></div>`}</div>
      <div class="field"><label>${esc(t('noteText'))}</label><textarea name="text" required style="font-family:inherit"></textarea></div>
      </div><div class="sfoot"><button type="submit">${esc(t('save'))}</button></div></form>`);
    const f = $('#fNote'); f.guard.value = gid || '';
    f.post.onchange = () => { f.guard.innerHTML = guardSel(f.post.value); };
    f.onsubmit = e => {
      e.preventDefault();
      const n = { id: GP.uid(), postId: f.post.value, guardId: f.guard.value || null, ts: Date.now(), kind: f.kind.value, text: f.text.value.trim(), vis: fixed || f.vis.value, by: meId() };
      D.notes.push(n);
      GP.sync('notes', 'insert', n).then(ok => { if (!ok) { D.notes.pop(); toast(failMsg()); return; } closeModal(); afterChange(); toast(t('saved')); if (!$('#drawer').hidden && n.guardId) openGuard(n.guardId); });
    };
  }
  function concernForm() {
    const cur = D.posts.find(x => x.code.toLowerCase() === S.ci.code.trim().toLowerCase()), first = cur ? cur.id : (scoped()[0] || {}).id;
    modal(`<div class="mh"><h1>${lockIcon} ${esc(t('conLine'))}</h1><button type="button" class="x" data-modal-close aria-label="${esc(t('cancel'))}">✕</button></div><form id="fCon" class="sform"><div class="fcard"><p class="mut">${esc(t('conHelp'))}</p><div class="field"><label>${esc(t('pickPost'))}</label>${postSelect(first)}</div>
      <div class="field"><label>${esc(t('noteText'))}</label><textarea name="text" required style="font-family:inherit"></textarea></div>
      </div><div class="sfoot"><button type="submit">${esc(t('send'))}</button></div></form>`);
    const f = $('#fCon');
    f.onsubmit = e => {
      e.preventDefault();
      const n = { id: GP.uid(), postId: f.post.value, guardId: ME && ME.guard_id ? ME.guard_id : null, ts: Date.now(), kind: 'concern', text: f.text.value.trim(), vis: 'mgmt', by: meId() };
      D.notes.push(n);
      GP.sync('notes', 'insert', n).then(ok => { if (!ok) { D.notes.pop(); toast(failMsg()); return; } closeModal(); toast(t('conSent')); });
    };
  }
  function missionForm(pid, reason) {
    if (!(D.inspectors || []).length) return toast(t('noInspectors'));
    const due = GP.dayKey(Date.now() + 3 * DAY);
    modal(`<div class="mh"><h1>${esc(t('dispatch'))}</h1><button type="button" class="x" data-modal-close aria-label="${esc(t('cancel'))}">✕</button></div><form id="fMis" class="sform"><div class="fcard"><p class="mut">${esc(t('coverHint'))}</p><div class="field"><label>${esc(t('pickPost'))}</label>${postSelect(pid)}</div>
      <div class="fgrid"><div class="field"><label>${esc(t('assign'))}</label><select name="q">${D.inspectors.map(q => `<option value="${q.id}">${esc(aliasOf(q))}</option>`).join('')}</select></div>
      <div class="field"><label>${esc(t('reason'))}</label><select name="reason">${['incident', 'complaint', 'bias', 'random'].map(r => `<option value="${r}"${r === reason ? ' selected' : ''}>${esc(t('rs_' + r))}</option>`).join('')}</select></div></div>
      <div class="field"><label>${esc(t('dueBy'))}</label><input type="date" name="due" value="${due}" dir="ltr"></div>
      <div class="field"><label>${esc(t('note'))}</label><textarea name="note" style="min-height:60px;font-family:inherit"></textarea></div>
      </div><div class="sfoot"><button type="submit">${esc(t('send'))}</button></div></form>`);
    const f = $('#fMis');
    f.onsubmit = e => {
      e.preventDefault();
      const m = { id: GP.uid(), postId: f.post.value, inspector: f.q.value, reason: f.reason.value, note: f.note.value.trim(), status: 'open', due: f.due.value || null, ts: Date.now(), doneTs: null };
      D.missions.push(m);
      GP.sync('missions', 'insert', m).then(ok => { if (!ok) { D.missions.pop(); toast(failMsg()); return; } closeModal(); afterChange(); toast(t('missionSent')); });
    };
  }
  function auditForm(mid, pid) {
    modal(`<div class="mh"><h1>${esc(t('fileReport'))}</h1><button type="button" class="x" data-modal-close aria-label="${esc(t('cancel'))}">✕</button></div><form id="fAud" class="sform"><div class="fcard"><div class="field"><label>${esc(t('pickPost'))}</label>${postSelect(pid)}</div>
      ${ITEMS.map(tri).join('')}
      <div class="field"><div class="l">${esc(t('fairQ'))}</div><div class="rate">${['fair', 'mixed', 'unfair'].map((k, i) => `<label><input type="radio" name="fair" value="${k}"${i === 1 ? ' checked' : ''}><span>${esc(t(k))}</span></label>`).join('')}</div></div>
      ${(() => { const ms = mid && D.missions.find(x => x.id === mid); return ms && ms.reason !== 'random' ? `<div class="field"><div class="l">${esc(t('verdictQ'))}</div><div class="rate">${['confirmed', 'partial', 'denied', ''].map((k, i) => `<label><input type="radio" name="vd" value="${k}"${i === 0 ? ' checked' : ''}><span>${esc(t(k ? 'v_' + k : 'v_na'))}</span></label>`).join('')}</div></div>` : ''; })()}
      <div class="field"><label>${esc(t('headcount'))}</label><input type="number" name="hc" min="0" max="99" dir="ltr"></div>
      <div class="field"><label>${esc(t('note'))}</label><textarea name="note" style="min-height:70px;font-family:inherit"></textarea></div>
      ${photoField()}
      </div><div class="sfoot"><button type="submit">${esc(t('save'))}</button></div></form>`);
    const f = $('#fAud'); gate(f, ITEMS, t('save'), true);
    f.onsubmit = e => {
      e.preventDefault(); const items = {}; let sum = 0; if (ITEMS.some(k => !picked(f, k))) return; ITEMS.forEach(k => { items[k] = +picked(f, k); sum += items[k]; });
      readPhoto(f.photo.files[0], async ph => {
        const a = { id: GP.uid(), postId: f.post.value, missionId: mid || null, inspector: meId(), ts: Date.now(), items, score: Math.round(sum / 25 * 100), fairness: f.fair.value, verdict: f.vd ? (f.vd.value || null) : null, headcount: f.hc.value === '' ? null : +f.hc.value, note: f.note.value.trim(), photo: ph || undefined };
        D.audits.push(a);
        if (!(await GP.sync('audits', 'insert', a))) { D.audits.pop(); toast(failMsg()); return; }
        const m = mid && D.missions.find(x => x.id === mid); if (m) { m.status = 'done'; m.doneTs = Date.now(); await GP.sync('missions', 'update', m); }
        if (a.note) { const n = { id: GP.uid(), postId: a.postId, guardId: null, ts: a.ts, kind: 'observation', text: a.note, vis: 'mgmt', by: meId() }; D.notes.push(n); await GP.sync('notes', 'insert', n); }
        closeModal(); afterChange(); toast(t('reportSent'));
      });
    };
  }
  /* turns a long form into short steps: any .wstep block is a step, data-for hides a step that does not apply */
  function wizard(f, free) {
    const steps = () => [...f.querySelectorAll('.wstep')].filter(s => !s.hidden), foot = f.querySelector('.sfoot'), sub = foot.querySelector('[type=submit]');
    const bar = document.createElement('div'), ttl = document.createElement('h2'); bar.className = 'fl-prog'; ttl.className = 'fl-q'; ttl.style.fontSize = '22px'; f.prepend(ttl); f.prepend(bar); f.classList.add('wz');
    const back = Object.assign(document.createElement('button'), { type: 'button', className: 'ghost', textContent: t('tdPrev') }), next = Object.assign(document.createElement('button'), { type: 'button', textContent: t('wzNext') });
    foot.prepend(next); foot.prepend(back);
    let i = 0;
    const show = () => { const L = steps(); i = Math.min(i, L.length - 1); f.querySelectorAll('.wstep').forEach(s => s.classList.toggle('cur', s === L[i])); bar.innerHTML = L.map((_, j) => `<i class="${j < i ? 'on' : j === i ? 'cur' : ''}"></i>`).join(''); ttl.textContent = L[i].dataset.title || ''; back.hidden = i === 0; next.hidden = i === L.length - 1; sub.hidden = !free && i !== L.length - 1; if (free) bar.querySelectorAll('i').forEach((el, j) => { el.style.cursor = 'pointer'; el.onclick = () => { i = j; show(); }; }); };
    const ok = () => [...steps()[i].querySelectorAll('input,select,textarea')].filter(x => !x.disabled && !x.closest('[hidden]')).every(x => x.reportValidity());
    next.onclick = () => { if (ok()) { i++; show(); } }; back.onclick = () => { i--; show(); };
    f.addEventListener('submit', e => { if (!free && i < steps().length - 1) { e.preventDefault(); e.stopImmediatePropagation(); next.click(); } }, true);
    f.addEventListener('change', () => setTimeout(show, 0));
    show();
  }
  const GSTAT = ['active', 'leave', 'suspended', 'left'];
  const gEm = (g, req) => `<div class="fcard em"><h3 class="fh">${esc(t('emergency'))}</h3>
      <div class="fgrid"><div class="field"><label>${esc(t('emName'))}${req ? ' *' : ''}</label><input name="emName" ${req ? 'required' : ''} value="${esc(g.emName || '')}"></div><div class="field"><label>${esc(t('emRel'))}${req ? ' *' : ''}</label><input name="emRel" ${req ? 'required' : ''} value="${esc(g.emRel || '')}" placeholder="${esc(t('emRelEx'))}"></div></div>
      <div class="field"><label>${esc(t('emPhone'))}${req ? ' *' : ''}</label><input name="emPhone" ${req ? 'required' : ''} dir="ltr" inputmode="tel" value="${esc(g.emPhone || '')}"></div></div>`;
  const gMore = (g, extra) => `<details class="fcard"><summary>${esc(t('moreInfo'))}</summary>${extra || ''}
      <div class="fgrid"><div class="field"><label>${esc(t('phone2'))}</label><input name="phone2" dir="ltr" inputmode="tel" value="${esc(g.phone2 || '')}"></div><div class="field"><label>${esc(t('area'))}</label><input name="area" value="${esc(g.area || '')}"></div></div>
      <div class="fgrid"><div class="field"><label>${esc(t('startDate'))}</label><input name="start" type="date" value="${esc(g.start || '')}"></div><div class="field"><label>${esc(t('gstatus'))}</label><select name="gstatus">${GSTAT.map(x => `<option value="${x}"${(g.status || 'active') === x ? ' selected' : ''}>${esc(t('gs_' + x))}</option>`).join('')}</select></div></div>
      <div class="fgrid"><div class="field"><label>${esc(t('trainedOn'))}</label><input name="trainedOn" type="date" value="${esc(g.trainedOn || '')}"></div><div class="field"><label>${esc(t('licensedOn'))}</label><input name="licensedOn" type="date" value="${esc(g.licensedOn || '')}"></div></div>
      <div class="field"><label>${esc(t('skills'))}</label><input name="skills" value="${esc(g.skills || '')}" placeholder="${esc(t('skillsEx'))}"></div></details>`;
  const canPay = () => S.role.t === 'admin' || S.role.t === 'entry';
  const gPay = g => canPay() ? `<div class="fcard"><h3 class="fh">${esc(t('salary'))}</h3><div class="fgrid"><div class="field"><label>${esc(t('salaryAmt'))}</label><input name="salary" type="number" min="0" step="any" dir="ltr" inputmode="decimal" value="${g.salary == null ? '' : esc(g.salary)}"></div><div class="field"><label>${esc(t('currency'))}</label><select name="cur">${['USD', 'SYP'].map(c => `<option value="${c}"${(g.cur || 'USD') === c ? ' selected' : ''}>${c}</option>`).join('')}</select></div></div></div>` : '';
  const syncPay = g => (GP.remote && canPay()) ? GP.sync('guard_pay', 'upsert', { id: g.id, salary: g.salary == null ? null : g.salary, cur: g.cur || 'USD' }) : Promise.resolve(true);
  const gFields = (g, req) => gEm(g, req) + gPay(g) + gMore(g);
  const gRead = f => ({ emName: f.emName.value.trim(), emRel: f.emRel.value.trim(), emPhone: f.emPhone.value.trim(), phone2: f.phone2.value.trim(), area: f.area.value.trim(), start: f.start.value, status: f.gstatus.value, trainedOn: f.trainedOn.value, licensedOn: f.licensedOn.value, skills: f.skills.value.trim(), ...(f.salary ? { salary: f.salary.value === '' ? null : +f.salary.value, cur: f.cur.value } : {}) });
  const noEm = g => !g.emPhone || !g.emName;
  function personForm(kind) {
    const adm = S.role.t === 'admin' || S.role.t === 'entry'; if (!adm) return;
    const k = S.role.t === 'entry' ? 'guard' : (kind || 'guard'), first = (D.posts[0] || {}).id;
    modal(`<div class="mh"><h1>${esc(t('addPerson'))}</h1><button type="button" class="x" data-modal-close aria-label="${esc(t('close'))}">✕</button></div><form id="fPer" class="sform">
      <div class="wstep" data-title="${esc(t('wzWho'))}"><div class="field"${S.role.t === 'entry' ? ' hidden' : ''}><label>${esc(t('kindLbl'))}</label><select name="kind">${(S.role.t === 'entry' ? ['guard'] : ['guard', 'supervisor', 'qa']).map(x => `<option value="${x}"${x === k ? ' selected' : ''}>${esc(t(x === 'qa' ? 'r_inspector' : 'r_' + x))}</option>`).join('')}</select></div>
      <div class="fcard"><div class="fgrid"><div class="field"><label>${esc(t('nameAr'))}</label><input name="nar" dir="rtl"></div><div class="field"><label>${esc(t('nameEn'))}</label><input name="nen" dir="ltr"></div></div>
      <div class="field"><label>${esc(t('phone'))}</label><input name="phone" dir="ltr" inputmode="tel"></div></div></div>
      <div class="wstep" data-title="${esc(t('wzWhere'))}"><div data-for="guard"><div class="fcard"><div class="fgrid"><div class="field"><label>${esc(t('pickPost'))}</label>${postSelect(first)}</div><div class="field"><label>${esc(t('shiftN'))}</label><select name="shift"><option value="0">1</option><option value="1">2</option><option value="2">3</option></select></div></div></div></div>
      <div data-for="supervisor"><div class="field"><label>${esc(t('gov'))}</label><select name="gov">${GP.GOVS.map(g => `<option value="${g.id}">${esc(g[lang])}</option>`).join('')}</select></div></div>
      <div data-for="qa"><div class="field"><label>${esc(t('alias'))} (${esc(t('nameAr'))})</label><input name="aar" dir="rtl"></div><div class="field"><label>${esc(t('alias'))} (${esc(t('nameEn'))})</label><input name="aen" dir="ltr"></div><p class="mut">${esc(t('coverHint'))}</p></div></div>
      <div class="wstep" data-for="guard" data-title="${esc(t('wzEmerg'))}">${gEm({}, true)}${gPay({})}
        ${gMore({}, `<div class="fgrid"><div class="field"><label>${esc(t('trained'))}</label><select name="trained"><option value="0">${esc(t('no'))}</option><option value="1">${esc(t('yes'))}</option></select></div><div class="field"><label>${esc(t('licensed'))}</label><select name="licensed"><option value="0">${esc(t('no'))}</option><option value="1">${esc(t('yes'))}</option></select></div></div><div class="field"><label>${esc(t('photo'))}</label><input type="file" name="photo" accept="image/*"></div>`)}</div>
      <div class="sfoot"><button type="submit">${esc(t('create'))}</button></div></form>`);
    const f = $('#fPer'), upd = () => {
      f.querySelectorAll('[data-for]').forEach(d => d.hidden = d.dataset.for !== f.kind.value);
      f.querySelectorAll('[data-for="guard"] [required]').forEach(i => i.disabled = f.kind.value !== 'guard');
      
    };
    f.onchange = upd; upd(); wizard(f);
    const nv = () => f.nar.setCustomValidity(f.nar.value.trim() || f.nen.value.trim() ? '' : t('nameAr')); f.nar.oninput = f.nen.oninput = nv; nv();
    f.onsubmit = e => {
      e.preventDefault(); const nar = f.nar.value.trim(), nen = f.nen.value.trim(), kd = f.kind.value; if (!nar && !nen) return;
      if (kd === 'guard') {
        readAvatar(f.photo.files[0], ph => {
        const g = { id: GP.uid(), name: nar || nen, name_ar: nar || nen, name_en: nen || nar, phone: f.phone.value.trim(), postId: f.post.value, shift: +f.shift.value, trained: f.trained.value === '1', licensed: f.licensed.value === '1', photo: ph || undefined, ...gRead(f) };
        D.guards.push(g); GP.sync('guards', 'insert', g).then(ok => ok ? syncPay(g) : false).then(ok => { if (!ok) { D.guards.pop(); toast(failMsg()); return; } closeModal(); afterChange(); toast(t('added')); openGuard(g.id); }); });
      } else if (GP.remote) { closeModal(); userForm(kd === 'qa' ? 'inspector' : 'supervisor', nar || nen, f.phone.value.trim()); }
      else if (kd === 'supervisor') { D.sups.push({ id: GP.uid(), name_ar: nar || nen, name_en: nen || nar, gov: f.gov.value, phone: f.phone.value.trim() }); GP.save(); closeModal(); afterChange(); toast(t('added')); }
      else { D.inspectors.push({ id: GP.uid(), name_ar: nar || nen, name_en: nen || nar, alias_ar: f.aar.value.trim() || nar || nen, alias_en: f.aen.value.trim() || nen || nar }); GP.save(); closeModal(); afterChange(); toast(t('added')); }
    };
  }
  function viewEntry() {
    const q = (S.f.q || '').trim().toLowerCase(), all = D.guards, withP = all.filter(g => g.photo).length, noPin = D.posts.filter(p => p.lat == null).length;
    const list = all.filter(g => (S.f.nophoto !== '1' || !g.photo) && (S.f.noem !== '1' || noEm(g)) && (!q || (nm(g) + ' ' + ((postOf(g.postId) || {}).code || '') + ' ' + (g.phone || '')).toLowerCase().includes(q)));
    return `<div class="wrap"><div class="hero"><div class="row"><div><h1>${esc(t('entry'))}</h1><p>${esc(t('entryNote'))}</p></div><span class="sp"></span><button data-act="person">${esc(t('addGuard'))}</button><button class="ghost" data-act="addPost">${esc(t('addPost'))}</button></div></div>
      <div class="kpis">${[[t('k_guards'), all.length], [t('withPhoto'), all.length ? `<span dir="ltr">${Math.round(withP / all.length * 100)}%</span>` : '—'], [t('noPhoto'), all.length - withP], [t('k_posts'), D.posts.length], [t('k_nopin'), noPin], [t('noEmN'), all.filter(noEm).length]].map(([l, v]) => `<div class="card kpi"><b>${v}</b><span>${esc(l)}</span></div>`).join('')}</div>
      ${(() => { const paid = all.filter(g => g.status !== 'left'), tot = c => paid.filter(g => g.salary != null && (g.cur || 'USD') === c).reduce((n, g) => n + g.salary, 0), cnt = c => paid.filter(g => g.salary != null && (g.cur || 'USD') === c).length, none = paid.filter(g => g.salary == null).length; return `<div class="kpis" style="margin-top:12px">${['USD', 'SYP'].map(c => `<div class="card"><div class="mut">${esc(t('payTotal'))} · ${c}</div><b dir="ltr" style="font-size:22px">${tot(c).toLocaleString('en')}</b><div class="mut">${cnt(c)} ${esc(t('k_guards').toLowerCase())}</div></div>`).join('')}<div class="card"><div class="mut">${esc(t('noSalary'))}</div><b style="font-size:22px">${none}</b><div class="mut">${esc(t('payNote'))}</div></div></div>`; })()}
      <div class="row" style="margin:14px 0"><input data-f="q" type="search" value="${esc(S.f.q || '')}" placeholder="${esc(t('search'))}" style="max-width:320px"><select data-f="nophoto" style="width:auto"><option value="">${esc(t('allKinds'))}</option><option value="1"${S.f.nophoto === '1' ? ' selected' : ''}>${esc(t('onlyNoPhoto'))}</option></select><select data-f="noem" style="width:auto"><option value="">${esc(t('emAll'))}</option><option value="1"${S.f.noem === '1' ? ' selected' : ''}>${esc(t('emOnlyMissing'))}</option></select><span class="mut">${list.length}</span></div>
      <div class="tscroll"><table><thead><tr><th>${esc(t('name'))}</th><th>${esc(t('phone'))}</th><th>${esc(t('post'))}</th><th>${esc(t('photo').split(' ')[0])}</th><th></th></tr></thead><tbody>
      ${list.slice(0, S.lim).map(g => { const p = postOf(g.postId); return `<tr><td><span class="row" style="flex-wrap:nowrap">${avatar(g, 34)}${esc(nm(g))}</span></td><td dir="ltr">${esc(g.phone || '')}</td><td>${esc(p ? p.code : '—')}</td><td><span class="chip ${g.photo ? 'ok' : 'warn'}">${esc(t(g.photo ? 'withPhoto' : 'noPhoto'))}</span> <span class="chip ${noEm(g) ? 'bad' : 'ok'}">${esc(t(noEm(g) ? 'emNo' : 'emYes'))}</span></td><td><button class="sm ghost" data-act="editG" data-id="${g.id}">${esc(t('editGuard'))}</button></td></tr>`; }).join('')}</tbody></table></div>
      ${list.length > S.lim ? `<p><button class="ghost" data-more>${esc(t('more'))}</button></p>` : ''}</div>`;
  }
  function editGuardForm(id) {
    const g = D.guards.find(x => x.id === id); if (!g) return;
    modal(`<div class="mh"><h1>${esc(t('editGuard'))}</h1><button type="button" class="x" data-modal-close aria-label="${esc(t('close'))}">✕</button></div><form id="fEg" class="sform"><div class="wstep" data-title="${esc(t('wzWho'))}"><div class="row" style="flex-wrap:nowrap;margin-bottom:14px">${avatar(g, 64)}<div class="field" style="flex:1;margin:0"><label>${esc(t('photo'))}</label><input type="file" name="photo" accept="image/*"></div></div>
      <div class="fcard"><div class="fgrid"><div class="field"><label>${esc(t('nameAr'))}</label><input name="nar" dir="rtl" value="${esc(g.name_ar || (/[\u0600-\u06FF]/.test(g.name || '') ? g.name : ''))}"></div><div class="field"><label>${esc(t('nameEn'))}</label><input name="nen" dir="ltr" value="${esc(g.name_en || (/[\u0600-\u06FF]/.test(g.name || '') ? '' : g.name || ''))}"></div></div>
      <div class="field"><label>${esc(t('phone'))}</label><input name="phone" dir="ltr" inputmode="tel" value="${esc(g.phone || '')}"></div></div></div>
      <div class="wstep" data-title="${esc(t('wzWhere'))}"><div class="fcard"><div class="fgrid"><div class="field"><label>${esc(t('pickPost'))}</label>${postSelect(g.postId)}</div><div class="field"><label>${esc(t('shiftN'))}</label><select name="shift"><option value="0">1</option><option value="1">2</option><option value="2">3</option></select></div></div></div></div>
      <div class="wstep" data-title="${esc(t('wzEmerg'))}">${gFields(g, false)}</div>
      <div class="sfoot"><button type="submit">${esc(t('save'))}</button></div></form>`);
    const f = $('#fEg'); f.shift.value = g.shift; wizard(f, true);
    f.onsubmit = e => {
      e.preventDefault(); const old = { ...g };
      readAvatar(f.photo.files[0], ph => {
        const nar = f.nar.value.trim(), nen = f.nen.value.trim(); if (!nar && !nen) return;
        Object.assign(g, { name_ar: nar || nen, name_en: nen || nar, name: nar || nen, phone: f.phone.value.trim(), postId: f.post.value, shift: +f.shift.value, ...gRead(f) }); if (ph) g.photo = ph;
        GP.sync('guards', 'update', g).then(ok => ok ? syncPay(g) : false).then(ok => { if (!ok) { Object.assign(g, old); toast(failMsg()); return; } closeModal(); afterChange(); toast(t('saved')); });
      });
    };
  }
  function addPostForm() {
    modal(`<div class="mh"><h1>${esc(t('addPost'))}</h1><button type="button" class="x" data-modal-close aria-label="${esc(t('close'))}">✕</button></div><form id="fAp" class="sform">
      <div class="wstep" data-title="${esc(t('wzPost1'))}"><div class="fcard"><div class="fgrid"><div class="field"><label>${esc(t('code'))} *</label><input name="code" required dir="ltr" placeholder="DAM-001"></div><div class="field"><label>${esc(t('name'))}</label><input name="name"></div></div></div></div>
      <div class="wstep" data-title="${esc(t('wzPost2'))}"><div class="fcard"><div class="fgrid"><div class="field"><label>${esc(t('cli'))}</label><input name="client" list="cl-list"><datalist id="cl-list">${D.clients.map(c => `<option value="${esc(nm(c))}">`).join('')}</datalist></div>
      <div class="field"><label>${esc(t('gov'))}</label><select name="gov">${GP.GOVS.map(g => `<option value="${g.id}">${esc(g[lang])}</option>`).join('')}</select></div></div></div></div>
      <div class="wstep" data-title="${esc(t('wzPost3'))}"><div class="fcard"><div class="field" style="margin-bottom:0"><label>${esc(t('gps'))}</label><input name="n" type="number" min="1" max="20" value="1" dir="ltr"></div></div>
      <details class="fcard"><summary>${esc(t('mapLoc'))}</summary><div class="fgrid"><div class="field"><label>${esc(t('latLbl'))}</label><input name="lat" dir="ltr" inputmode="decimal"></div><div class="field"><label>${esc(t('lngLbl'))}</label><input name="lng" dir="ltr" inputmode="decimal"></div></div><p class="mut" style="font-size:12.5px;margin:0">${esc(t('mapLocHint'))}</p></details></div>
      <div class="sfoot"><button type="submit">${esc(t('save'))}</button></div></form>`);
    const f = $('#fAp'); wizard(f);
    f.onsubmit = e => {
      e.preventDefault(); const code = f.code.value.trim(); if (D.posts.some(p => p.code.toLowerCase() === code.toLowerCase())) return toast(t('rowsDup'));
      let lat = parseFloat(f.lat.value), lng = parseFloat(f.lng.value); if (isNaN(lat) || isNaN(lng)) lat = lng = null; else if (lat < 32 || lat > 37.5 || lng < 35.5 || lng > 42.5) return toast(t('rowsOut'));
      const n = Math.max(1, parseInt(f.n.value) || 1), res = { ok: [{ code, name: f.name.value.trim() || code, client: f.client.value.trim(), gov: f.gov.value, lat, lng, shifts: [{ s: 6, e: 18, n }, { s: 18, e: 6, n }], sup: '', contractEnd: '' }] };
      if (GP.remote) importPostsRemote(res).then(m => { if (m < 0) return toast(failMsg()); closeModal(); afterChange(); toast(t('added')); });
      else { importPosts(res, 'add'); closeModal(); afterChange(); toast(t('added')); }
    };
  }
  const vCls = v => v === 'confirmed' ? 'ok' : v === 'partial' ? 'warn' : 'bad';
  const vChipFor = id => { const v = (D.verifs || []).filter(x => x.refId === id).sort((a, b) => b.ts - a.ts)[0]; return v ? `<span class="chip ${vCls(v.verdict)}">${lockIcon}${esc(t('v_' + v.verdict))}</span>` : ''; };
  function verifyForm(id) {
    const i = D.incidents.find(x => x.id === id); if (!i) return; const p = postOf(i.postId);
    modal(`<div class="mh"><h1>${lockIcon} ${esc(t('verifTitle'))}</h1><button type="button" class="x" data-modal-close aria-label="${esc(t('cancel'))}">✕</button></div><form id="fVer" class="sform"><div class="fcard"><div class="card" style="margin-bottom:12px"><b>${esc(p.code)} · ${esc(nm(p))}</b><div class="mut">${esc(incType(i.type))} · ${fmtD(i.ts)}</div><p style="margin:6px 0 0">${esc(i['text_' + lang] || i.text)}</p></div>
      <div class="field"><div class="l">${esc(t('verdictQ'))}</div>${choices('vd', ['confirmed', 'partial', 'denied'].map(k => [k, t('v_' + k)]))}</div>
      <div class="field"><label>${esc(t('note'))}</label><textarea name="note" style="min-height:70px;font-family:inherit"></textarea></div>
      ${photoField()}
      </div><div class="sfoot"><button type="submit">${esc(t('save'))}</button></div></form>`);
    const f = $('#fVer'); gate(f, ['vd'], t('save'));
    f.onsubmit = e => {
      e.preventDefault();
      if (!picked(f, 'vd')) return;
      readPhoto(f.photo.files[0], ph => {
        const v = { id: GP.uid(), kind: 'incident', refId: i.id, postId: i.postId, inspector: meId(), ts: Date.now(), verdict: picked(f, 'vd'), note: f.note.value.trim(), photo: ph || undefined };
        D.verifs.push(v);
        GP.sync('verifications', 'insert', v).then(ok => { if (!ok) { D.verifs.pop(); toast(failMsg()); return; } closeModal(); afterChange(); toast(t('verifSent')); });
      });
    };
  }
  function guideModal() {
    const reasonsL = [['low_score', 'bad'], ['missed_checkin', 'bad'], ['high_incident', 'bad'], ['mid_score', 'warn'], ['never_insp', 'warn'], ['overdue_insp', 'warn'], ['open_incident', 'warn'], ['short_staff', 'warn'], ['no_pin', 'warn']];
    modal(`<div class="guide"><div class="row"><h1 style="margin:0">${esc(t('guide'))}</h1><span class="sp"></span><button class="ghost sm" data-modal-close>${esc(t('close'))}</button></div>
      <h3>${esc(t('legendTitle'))}</h3><div class="gl"><i class="dot ok"></i>${esc(t('pinGood'))}</div><div class="gl"><i class="dot warn"></i>${esc(t('pinWarn'))}</div><div class="gl"><i class="dot bad"></i>${esc(t('pinBad'))}</div><p class="mut">${esc(t('clusterNote'))}</p>
      <h3>${esc(t('whyFlag'))}</h3>${reasonsL.map(([k, l]) => `<div class="gl"><i class="dot ${l}"></i>${esc(t(k))}</div>`).join('')}
      <h3>${esc(t('bands'))}</h3><p>${['b90', 'b75', 'b60', 'b0'].map(k => esc(t(k))).join('<br>')}</p>
      <h3>${esc(t('whoSees'))}</h3>${['ws_admin', 'ws_sup', 'ws_client', 'ws_guard', 'ws_entry'].concat(S.role.t === 'admin' || S.role.t === 'qa' ? ['ws_qa'] : []).map(k => `<p>${esc(t(k))}</p>`).join('')}</div>`, true);
  }
  function renderLegend() {
    const m = $('#map'); if (!m) return; let L = $('#legend'), was = L ? L.querySelector('details').open : window.innerWidth > 860;
    if (!L) { L = document.createElement('div'); L.id = 'legend'; m.appendChild(L); L.addEventListener('click', e => { e.stopPropagation(); if (e.target.closest('[data-act="guide"]')) guideModal(); }); L.addEventListener('dblclick', e => e.stopPropagation()); }
    L.innerHTML = `<details${was ? ' open' : ''}><summary>${esc(t('legendTitle'))}</summary><p><i class="dot ok"></i>${esc(t('pinGood'))}</p><p><i class="dot warn"></i>${esc(t('pinWarn'))}</p><p><i class="dot bad"></i>${esc(t('pinBad'))}</p><span class="mut">${esc(t('clusterNote'))}</span><button class="sm ghost" data-act="guide">${esc(t('moreGuide'))}</button></details>`;
  }

  /* ---------- people and roles (management, shared database only) ----------
     Everyone in one searchable list: accounts, plus guards who have no account yet.
     Only the super admin (the first management account) may give, change or remove roles; the server enforces it. */
  const ROLES = ['guard', 'supervisor', 'entry', 'admin', 'inspector', 'client'];
  const PPL = { q: '', f: 'all', n: 50 };
  const owner = () => !!(GP.remote && ME && ME.owner);
  const roleName = u => t(u.owner ? 'r_owner' : 'r_' + u.role);
  /* search forgives the usual Arabic spelling differences */
  const fold = s => String(s || '').toLowerCase().replace(/[ً-ٟـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
  function peopleAll() {
    const U = D.profiles || [], linked = new Set(U.map(u => u.guard_id).filter(Boolean));
    const where = gid => { const g = D.guards.find(x => x.id === gid), p = g && postOf(g.postId); return p ? p.code + ' · ' + nm(p) : ''; };
    const acc = U.map(u => {
      const g = u.guard_id && D.guards.find(x => x.id === u.guard_id), c = u.role === 'client' && u.client_id && cliOf(u.client_id);
      const extra = u.role === 'guard' ? where(u.guard_id) : c ? nm(c) : u.role === 'inspector' && u.alias ? u.alias : u.role === 'supervisor' ? t('pplPosts').replace('{n}', D.posts.filter(p => p.sup === u.id).length) : '';
      return { u, f: u.owner ? 'admin' : u.role, name: u.name, sub: [u.email, u.phone || (g && g.phone), extra].filter(Boolean), key: fold([u.name, u.email, u.phone, u.alias, g && nm(g), g && g.phone, extra].join(' ')) };
    }).sort((a, b) => (b.u.owner - a.u.owner) || String(a.name).localeCompare(String(b.name), lang));
    const rest = D.guards.filter(g => !linked.has(g.id) && g.status !== 'left').map(g => ({ g, f: 'none', name: nm(g), sub: [g.phone, where(g.id)].filter(Boolean), key: fold([g.name, g.name_ar, g.name_en, g.phone, where(g.id)].join(' ')) })).sort((a, b) => String(a.name).localeCompare(String(b.name), lang));
    return acc.concat(rest);
  }
  function peopleList() {
    const words = fold(PPL.q).split(/\s+/).filter(Boolean), found = peopleAll().filter(x => words.every(w => x.key.includes(w)));
    const chips = ['all'].concat(ROLES, 'none').map(k => { const n = k === 'all' ? found.length : found.filter(x => x.f === k).length; return `<button type="button" data-act="pplF" data-k="${k}" aria-pressed="${PPL.f === k}">${esc(t(k === 'all' ? 'pplAll' : k === 'none' ? 'pplNone' : 'r_' + k))} <b>${n}</b></button>`; }).join('');
    const L = found.filter(x => PPL.f === 'all' || x.f === PPL.f);
    const row = x => {
      const u = x.u, btn = (a, label, id, cls) => `<button type="button" class="sm ${cls || 'ghost'}" data-act="${a}" data-id="${id}">${esc(t(label))}</button>`;
      const acts = !u ? (owner() ? btn('giveAcc', 'pplGive', x.g.id, 'primary') : '') : u.id === ME.id ? '' :
        (owner() ? btn('roleUser', 'pplChange', u.id, 'primary') : '') + (u.owner ? '' : btn('resetPw', 'resetPw', u.id)) + (owner() ? btn('rmUser', 'removeU', u.id) : '');
      return `<li class="pr${u && u.owner ? ' own' : ''}"><div class="pt"><b>${esc(x.name)}${u && u.id === ME.id ? ` <span class="mut">(${esc(t('pplYou'))})</span>` : ''}</b><span class="chip ${u ? (u.owner ? 'red' : '') : 'warn'}">${esc(u ? roleName(u) : t('pplNone'))}</span></div>
        <div class="ps">${x.sub.map(v => `<span dir="auto">${esc(v)}</span>`).join('')}</div>${acts ? `<div class="pa">${acts}</div>` : ''}</li>`;
    };
    return `<div class="pfil" role="group" aria-label="${esc(t('roleLbl'))}">${chips}</div>${L.length ? `<ul class="plist">${L.slice(0, PPL.n).map(row).join('')}</ul>` : `<p class="mut">${esc(t('srNone'))}</p>`}${L.length > PPL.n ? `<p><button type="button" class="ghost" data-act="pplMore">${esc(t('more'))} (${L.length - PPL.n})</button></p>` : ''}`;
  }
  const drawPeople = () => { const el = $('#pplList'); if (el) el.innerHTML = peopleList(); };
  document.addEventListener('input', e => { if (e.target.id !== 'pplQ') return; PPL.q = e.target.value; PPL.n = 50; drawPeople(); });
  function viewUsers() {
    return `<div class="wrap ppl"><div class="row"><h1 style="margin:0">${esc(t('users'))}</h1><span class="sp"></span>${owner() ? `<button type="button" data-act="newUser">${esc(t('newUser'))}</button>` : ''}</div>
      <p class="pnote${owner() ? ' own' : ''}">${owner() ? `<b>${esc(t('r_owner'))}</b> ` : ''}${esc(t(owner() ? 'pplOwnerNote' : 'pplReadNote'))}</p>
      <div class="srch">${ic('search')}<input id="pplQ" type="search" value="${esc(PPL.q)}" placeholder="${esc(t('pplSearch'))}" aria-label="${esc(t('pplSearch'))}" autocomplete="off"></div>
      <div id="pplList">${peopleList()}</div></div>`;
  }
  /* the extra fields each role needs */
  const roleFields = () => `<div class="field" data-for="client" hidden><label>${esc(t('pickClientU'))}</label><select name="client_id"><option value=""></option>${D.clients.map(c => `<option value="${c.id}">${esc(nm(c))}</option>`).join('')}</select></div>
      <div class="field" data-for="guard" hidden><label>${esc(t('pickGuard'))}</label><select name="guard_id"><option value=""></option>${D.guards.map(g => { const p = postOf(g.postId); return `<option value="${g.id}">${esc(nm(g))} · ${esc(p ? p.code : '')}</option>`; }).join('')}</select></div>
      <div class="field" data-for="inspector" hidden><label>${esc(t('alias'))}</label><input name="alias"><p class="mut">${esc(t('aliasHint'))}</p></div>
      <div class="field" data-for="supervisor" hidden><label>${esc(t('gov'))}</label><select name="gov"><option value=""></option>${GP.GOVS.map(g => `<option value="${g.id}">${esc(g[lang])}</option>`).join('')}</select></div>`;
  const roleSelect = () => `<div class="field"><label>${esc(t('roleLbl'))}</label><select name="role">${ROLES.map(r => `<option value="${r}">${esc(t('r_' + r))}</option>`).join('')}</select><p class="mut" id="roleHelp"></p></div>`;
  function bindRole(f) {
    const sync = () => { f.querySelectorAll('[data-for]').forEach(d => d.hidden = d.dataset.for !== f.role.value); $('#roleHelp').textContent = t('rh_' + f.role.value); f.guard_id.required = false; };
    f.role.onchange = sync; sync();
  }
  function userForm(preset, pname, pphone, gid) {
    if (!owner()) return toast(t('pplReadNote'));
    modal(`<div class="mh"><h1>${esc(t('newUser'))}</h1><button type="button" class="x" data-modal-close aria-label="${esc(t('cancel'))}">✕</button></div><form id="fUser" class="sform"><div class="fcard">
      <div class="field"><label>${esc(t('fullName'))}</label><input name="name" required value="${esc(pname || '')}"></div>
      <div class="field"><label>${esc(t('email'))}</label><input name="email" type="email" required dir="ltr" autocomplete="off"></div>
      <div class="field"><label>${esc(t('pwHint'))}</label><div class="row" style="flex-wrap:nowrap"><input name="pw" type="text" minlength="12" required dir="ltr" autocomplete="off" style="flex:1"><button type="button" class="ghost sm" id="pwGen">${esc(t('pwGen'))}</button></div></div>
      ${roleSelect()}${roleFields()}</div><div class="sfoot"><button type="submit">${esc(t('create'))}</button></div></form>`);
    const f = $('#fUser'); $('#pwGen').onclick = () => { f.pw.value = genPw(); };
    if (preset) f.role.value = preset; if (gid) f.guard_id.value = gid; bindRole(f);
    f.onsubmit = e => {
      e.preventDefault(); const pr = pwProblem(f.pw.value, f.email.value); if (pr) return toast(pr);
      if (f.role.value === 'guard' && !f.guard_id.value) return toast(t('pickGuard'));
      const btn = f.querySelector('[type=submit]'); btn.disabled = true;
      GP.remote.api('POST', { name: f.name.value.trim(), email: f.email.value.trim(), password: f.pw.value, role: f.role.value, client_id: f.client_id.value || null, guard_id: f.guard_id.value || null, gov: f.gov.value || null, phone: pphone || null, alias: f.alias.value.trim() || null }).then(r => {
        btn.disabled = false; if (r.error) return toast(r.error);
        closeModal(); toast(t('created')); reloadRemote();
      });
    };
  }
  function roleForm(id) {
    const u = (D.profiles || []).find(x => x.id === id); if (!u || !owner() || u.owner) return;
    const posts = D.posts.filter(p => p.sup === u.id).length;
    modal(`<div class="mh"><h1>${esc(t('pplChange'))}</h1><button type="button" class="x" data-modal-close aria-label="${esc(t('cancel'))}">✕</button></div><form id="fRole" class="sform"><div class="fcard">
      <p><b>${esc(u.name)}</b><br><span class="mut" dir="ltr">${esc(u.email || '')}</span></p>
      ${roleSelect()}${roleFields()}<p class="msg bad" id="roleWarn" hidden></p><p class="mut">${esc(t('pplResign'))}</p></div><div class="sfoot"><button type="submit">${esc(t('save'))}</button></div></form>`);
    const f = $('#fRole'); f.role.value = u.role; f.guard_id.value = u.guard_id || ''; f.client_id.value = u.client_id || ''; f.alias.value = u.alias || ''; f.gov.value = u.gov || ''; bindRole(f);
    const warn = () => { const w = $('#roleWarn'), lose = u.role === 'supervisor' && f.role.value !== 'supervisor' && posts; w.hidden = !lose; w.textContent = lose ? t('pplLosePosts').replace('{n}', posts) : ''; };
    f.addEventListener('change', warn); warn();
    f.onsubmit = e => {
      e.preventDefault(); const r = f.role.value;
      if (r === 'guard' && !f.guard_id.value) return toast(t('pickGuard'));
      if (r === 'client' && !f.client_id.value) return toast(t('pickClientU'));
      const btn = f.querySelector('[type=submit]'); btn.disabled = true;
      GP.remote.api('PUT', { id: u.id, role: r, guard_id: f.guard_id.value || null, client_id: f.client_id.value || null, alias: f.alias.value.trim() || null, gov: f.gov.value || null }).then(res => {
        btn.disabled = false; if (res.error) return toast(res.error);
        closeModal(); toast(t('pplSaved')); reloadRemote();
      });
    };
  }
  /* supervisors named in an import file who have no account yet: make them all in one go, so the posts link to them */
  const missingSups = res => { const have = new Set((D.sups || []).map(x => fold(x.name))), out = new Map(); res.ok.forEach(r => { const k = fold(r.sup); if (k && !have.has(k)) { const o = out.get(k) || { name: r.sup, n: 0 }; o.n++; out.set(k, o); } }); return Array.from(out.values()).sort((a, b) => b.n - a.n); };
  function supNotice(res) {
    if (!owner()) return '';
    const m = missingSups(res);
    return m.length ? `<div class="warnbox" style="margin:0 0 10px"><p style="margin:0 0 8px">${esc(t('bsNotice').replace('{n}', m.length))}</p><button type="button" data-act="bulkSup">${esc(t('bsButton'))}</button></div>` : '';
  }
  function bulkSupForm() {
    if (!owner()) return;
    const m = missingSups(analysePosts(S.imp.posts, D.posts.map(p => p.code))); if (!m.length) return;
    const used = new Set((D.profiles || []).map(u => String(u.email || '').toLowerCase())); let i = 0;
    const next = () => { let e; do { e = 'supervisor' + (++i) + '@defensafe.com'; } while (used.has(e)); return e; };
    modal(`<div class="mh"><h1>${esc(t('bsButton'))}</h1><button type="button" class="x" data-modal-close aria-label="${esc(t('cancel'))}">✕</button></div><form id="fBulk" class="sform"><div class="fcard"><p class="mut" style="margin:0 0 12px">${esc(t('bsHelp'))}</p>
      ${m.map((s, k) => `<div class="field"><label>${esc(s.name)} · ${esc(t('pplPosts').replace('{n}', s.n))}</label><input type="email" dir="ltr" required autocomplete="off" data-k="${k}" value="${next()}"></div>`).join('')}</div>
      <div class="sfoot"><button type="submit">${esc(t('bsCreate').replace('{n}', m.length))}</button></div></form>`);
    const f = $('#fBulk');
    f.onsubmit = async e => {
      e.preventDefault(); const btn = f.querySelector('[type=submit]'), emails = m.map((s, k) => f.querySelector(`[data-k="${k}"]`).value.trim().toLowerCase());
      if (new Set(emails).size !== emails.length) return toast(t('bsSame'));
      btn.disabled = true; const done = [], bad = [];
      for (let k = 0; k < m.length; k++) {
        btn.textContent = (k + 1) + ' / ' + m.length;
        const pw = genPw(), r = await GP.remote.api('POST', { name: m[k].name, email: emails[k], password: pw, role: 'supervisor' });
        if (r.error) bad.push(m[k].name + ': ' + r.error); else done.push({ name: m[k].name, email: emails[k], pw });
      }
      await reloadRemote(); bulkResult(done, bad);
    };
  }
  /* the passwords exist only here, once: nothing stores them in readable form */
  function bulkResult(done, bad) {
    modal(`<div class="mh"><h1>${esc(t('bsDone').replace('{n}', done.length))}</h1><button type="button" class="x" data-modal-close aria-label="${esc(t('close'))}">✕</button></div>
      ${done.length ? `<p class="warnbox">${esc(t('bsOnce'))}</p><div class="tscroll"><table><thead><tr><th>${esc(t('name'))}</th><th>${esc(t('email'))}</th><th>${esc(t('password'))}</th></tr></thead><tbody>${done.map(d => `<tr><td>${esc(d.name)}</td><td dir="ltr">${esc(d.email)}</td><td dir="ltr"><code>${esc(d.pw)}</code></td></tr>`).join('')}</tbody></table></div><p><button type="button" id="bsSave">${esc(t('bsSave'))}</button></p>` : ''}
      ${bad.length ? `<div class="msg bad">${bad.map(esc).join('<br>')}</div>` : ''}`, true);
    const b = $('#bsSave'); if (b) b.onclick = () => download('supervisor-accounts.csv', '﻿name,email,password\n' + done.map(d => [d.name, d.email, d.pw].map(csvCell).join(',')).join('\n'));
  }
  async function reloadRemote() { try { const r = await GP.remote.load(); D = r.db; ME = r.me; calc(); render(); } catch (e) { toast(t('loadFail')); } }

  /* ---------- login + boot ---------- */
  /* slow down password guessing: 5 wrong tries, then a growing wait (the server also rate-limits) */
  let LG = (() => { try { const v = JSON.parse(lsGet('gp.lg') || '{}'); return { n: +v.n || 0, until: +v.until || 0 }; } catch (e) { return { n: 0, until: 0 }; } })();
  /* sign out automatically when nobody touches the app: 30 minutes (guards on a shift: 8 hours) */
  let idleT = null;
  function watchIdle() {
    const lim = (ME && ME.role === 'guard' ? 8 * 60 : 30) * 60000, bump = () => { clearTimeout(idleT); idleT = setTimeout(() => { if (GP.remote && ME && ME.role === 'guard' && GP.remote.offline()) { bump(); return; } if (GP.remote && ME) GP.remote.signOut().then(() => { D = null; ME = null; showLogin(t('idleOut')); }); }, lim); };
    ['pointerdown', 'keydown', 'touchstart', 'scroll'].forEach(ev => window.addEventListener(ev, bump, { passive: true })); bump();
  }
  function showLogin(msg) {
    document.documentElement.lang = lang; document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr'; document.title = t('app');
    ['#v-map', '#v-other', '#v-checkin'].forEach(x => $(x).hidden = true); $('#top').style.display = 'none'; $('#tabbar').hidden = true; document.body.classList.remove('hasbar'); $('#sampleBar').hidden = true; closeDrawer();
    const v = $('#v-login'); v.hidden = false;
    v.innerHTML = `<form class="login card" id="fLogin"><img class="lg lt" src="logo-black.png" alt="Defensafe"><img class="lg dk" src="logo-dark.png" alt="Defensafe"><div class="row"><h1 style="margin:0">${esc(t('app'))}</h1><span class="sp"></span><button type="button" class="ghost sm" data-lang>${esc(t('lang'))}</button></div>
      <div class="field" style="margin-top:16px"><label for="lgE">${esc(t('email'))}</label><input id="lgE" name="email" type="email" dir="ltr" autocomplete="username" required></div>
      <div class="field"><label for="lgP">${esc(t('password'))}</label><input id="lgP" name="pw" type="password" dir="ltr" autocomplete="current-password" required></div>
      <button type="submit" style="width:100%">${esc(t('signIn'))}</button>${msg ? `<div class="msg bad" role="alert">${esc(msg)}</div>` : ''}</form>`;
    $('#fLogin').onsubmit = async e => {
      e.preventDefault(); const f = e.target, b = f.querySelector('[type=submit]');
      const wait = Math.ceil((LG.until - Date.now()) / 1000);
      if (wait > 0) { showLogin(t('loginWait').replace('{s}', wait)); return; }
      b.disabled = true;
      const err = await GP.remote.signIn(f.email.value.trim(), f.pw.value);
      if (err) { LG.n++; if (LG.n >= 5) LG.until = Date.now() + Math.min(900, 30 * 2 ** (LG.n - 5)) * 1000; lsSet('gp.lg', JSON.stringify(LG)); showLogin(LG.n >= 5 ? t('loginWait').replace('{s}', Math.ceil((LG.until - Date.now()) / 1000)) : t('loginFail')); return; }
      LG = { n: 0, until: 0 }; lsSet('gp.lg', '{}');
      enter();
    };
  }
  async function enter() {
    const v = $('#v-login'); v.innerHTML = `<div class="login card"><p>${esc(t('loading'))}</p></div>`;
    try { const r = await GP.remote.load(); D = r.db; ME = r.me; }
    catch (e) { await GP.remote.signOut(); showLogin(e.code === 'noprofile' ? t('noProfile') : t('loadFail') + ': ' + (e.message || '')); return; }
    S.role = { admin: { t: 'admin' }, supervisor: { t: 'sup', id: ME.id }, client: { t: 'client', id: ME.client_id }, guard: { t: 'guard' }, inspector: { t: 'qa', id: ME.id }, entry: { t: 'entry' } }[ME.role] || { t: 'client', id: null };
    if (ME.role === 'guard' && D.posts[0]) S.ci.code = D.posts[0].code;
    calc(); render(); if (!watchIdle.on) { watchIdle.on = true; watchIdle(); }
  }
  async function boot() {
    if (!GP.remote) { D = GP.load(); const as = new URLSearchParams(location.search).get('as'); /* demo only: ?as=sup or ?as=guard opens that role, for side-by-side comparisons */ if (as === 'sup' && D.sups[0]) S.role = { t: 'sup', id: D.sups[0].id }; if (as === 'guard') { S.role = { t: 'guard' }; S.ci.code = D.posts[0].code; } calc(); render(); return; }
    GP.remote.onSignOut(() => { D = null; ME = null; showLogin(); });
    GP.remote.onFlushed = r => { if (!ME) return; reloadRemote(); toast(r.dropped ? t('sentSome').replace('{n}', r.dropped) : t('sentLateOk')); };
    $('#top').style.display = 'none'; $('#v-login').hidden = false; $('#v-login').innerHTML = `<div class="login card"><p>${esc(t('loading'))}</p></div>`;
    const sess = await GP.remote.init();
    if (sess) enter(); else showLogin();
  }
  boot();
  
})();
