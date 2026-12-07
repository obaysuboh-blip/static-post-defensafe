/* Data layer: sample seed (flagged), storage, helpers. Swap load/save for an API later. */
(function () {
  const GOVS = [
    { id: 'dam', en: 'Damascus', ar: 'دمشق', c: [33.513, 36.292], r: .05, w: 70 },
    { id: 'rif', en: 'Rif Dimashq', ar: 'ريف دمشق', c: [33.60, 36.45], r: .18, w: 60 },
    { id: 'ale', en: 'Aleppo', ar: 'حلب', c: [36.20, 37.16], r: .12, w: 80 },
    { id: 'hom', en: 'Homs', ar: 'حمص', c: [34.73, 36.72], r: .12, w: 60 },
    { id: 'ham', en: 'Hama', ar: 'حماة', c: [35.13, 36.75], r: .10, w: 35 },
    { id: 'lat', en: 'Latakia', ar: 'اللاذقية', c: [35.52, 35.79], r: .10, w: 50 },
    { id: 'tar', en: 'Tartus', ar: 'طرطوس', c: [34.89, 35.89], r: .08, w: 35 },
    { id: 'idl', en: 'Idlib', ar: 'إدلب', c: [35.93, 36.63], r: .10, w: 30 },
    { id: 'der', en: 'Deir ez-Zor', ar: 'دير الزور', c: [35.33, 40.14], r: .12, w: 40 },
    { id: 'raq', en: 'Raqqa', ar: 'الرقة', c: [35.95, 39.01], r: .10, w: 25 },
    { id: 'has', en: 'Al-Hasakah', ar: 'الحسكة', c: [36.50, 40.75], r: .12, w: 30 },
    { id: 'dar', en: 'Daraa', ar: 'درعا', c: [32.62, 36.10], r: .10, w: 35 },
    { id: 'suw', en: 'As-Suwayda', ar: 'السويداء', c: [32.71, 36.57], r: .08, w: 20 },
    { id: 'qun', en: 'Quneitra', ar: 'القنيطرة', c: [33.13, 35.82], r: .06, w: 10 }
  ];
  const TYPES = [['Bank branch', 'فرع مصرف'], ['Warehouse', 'مستودع'], ['Factory', 'معمل'], ['Hospital', 'مستشفى'], ['Hotel', 'فندق'],
    ['Office building', 'مبنى مكاتب'], ['School', 'مدرسة'], ['Mall', 'مجمع تجاري'], ['Fuel station', 'محطة وقود'], ['Telecom site', 'موقع اتصالات']];
  const PATTERNS = [[[6, 18], [18, 6]], [[6, 18], [18, 6]], [[6, 14], [14, 22], [22, 6]], [[8, 20]]];
  const FN = [['Ahmad', 'أحمد'], ['Mahmoud', 'محمود'], ['Khaled', 'خالد'], ['Omar', 'عمر'], ['Samer', 'سامر'], ['Fadi', 'فادي'], ['Bassel', 'باسل'], ['Rami', 'رامي'],
    ['Hassan', 'حسن'], ['Yazan', 'يزن'], ['Karam', 'كرم'], ['Wael', 'وائل'], ['Tarek', 'طارق'], ['Nabil', 'نبيل'], ['Ziad', 'زياد'], ['Majd', 'مجد'], ['Ali', 'علي'], ['Hadi', 'هادي']];
  const LN = [['Haddad', 'حداد'], ['Khoury', 'خوري'], ['Nasser', 'ناصر'], ['Darwish', 'درويش'], ['Aswad', 'أسود'], ['Sabbagh', 'صباغ'], ['Hamwi', 'حموي'],
    ['Zein', 'زين'], ['Masri', 'مصري'], ['Shami', 'شامي'], ['Halabi', 'حلبي'], ['Homsi', 'حمصي']];
  const INC_AR = { 'Attempted entry at the side gate.': 'محاولة دخول من البوابة الجانبية.', 'Missing equipment reported by the site contact.': 'أبلغ مسؤول الموقع عن فقدان معدات.', 'Fire alarm triggered, no damage.': 'انطلق إنذار الحريق دون أضرار.', 'Radio not working.': 'جهاز اللاسلكي لا يعمل.', 'Guard did not show up for the shift.': 'لم يحضر الحارس إلى الوردية.', 'Visitor dispute at the gate.': 'خلاف مع أحد الزوار عند البوابة.' };
  const KEY = 'gp.v1';
  const DAY = 864e5;

  const pad = (n, l = 2) => String(n).padStart(l, '0');
  const dayKey = ts => { const d = new Date(ts); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  let _u = 0;
  const uid = () => (window.crypto && crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + (_u++).toString(36) + Math.random().toString(36).slice(2, 5));
  function rng(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  function todayCheckins(db, R, now) {
    const h = new Date(now).getHours(), d0 = new Date(now); d0.setHours(0, 0, 0, 0);
    const gdByPost = {};
    db.guards.forEach(g => (gdByPost[g.postId] ||= []).push(g));
    db.posts.forEach(p => {
      if (p.lat == null) return;
      p.shifts.forEach((s, i) => {
        if (s.s > h || R() > .975) return;
        const g = (gdByPost[p.id] || []).find(x => x.shift === i);
        const ok = R() < .96;
        const ts = Math.min(d0.getTime() + s.s * 36e5 + R() * 20 * 6e4, now - 1000);
        db.checkins.push({ id: uid(), postId: p.id, guardId: g ? g.id : null, shift: i, ts, lat: p.lat + (R() - .5) * (ok ? .001 : .01), lng: p.lng + (R() - .5) * (ok ? .001 : .01), ok });
      });
    });
  }

  function seed() {
    const now = Date.now(), R = rng(20261116);
    const pick = a => a[Math.floor(R() * a.length)], rr = (a, b) => a + R() * (b - a), ri = (a, b) => Math.floor(rr(a, b + 1));
    const db = { v: 1, sample: true, seedDay: dayKey(now), posts: [], guards: [], sups: [], clients: [], inspections: [], checkins: [], incidents: [] };
    for (let i = 1; i <= 24; i++) db.clients.push({ id: 'c' + i, name_en: 'Sample client ' + pad(i), name_ar: 'عميل تجريبي ' + pad(i) });
    const total = 620, sw = GOVS.reduce((a, g) => a + g.w, 0);
    const counts = GOVS.map(g => Math.round(total * g.w / sw));
    const person = () => { const f = pick(FN), l = pick(LN); return { name_en: f[0] + ' ' + l[0], name_ar: f[1] + ' ' + l[1] }; };
    const phone = () => '+963 9' + ri(30, 99) + ' ' + ri(100, 999) + ' ' + ri(100, 999);
    const supsBy = {};
    GOVS.forEach((g, gi) => {
      const n = Math.max(1, Math.ceil(counts[gi] / 45)); supsBy[g.id] = [];
      for (let s = 0; s < n; s++) { const o = { id: 's-' + g.id + s, ...person(), gov: g.id, phone: phone() }; db.sups.push(o); supsBy[g.id].push(o); }
    });
    const quality = {}; let n = 0;
    GOVS.forEach((g, gi) => {
      for (let k = 1; k <= counts[gi]; k++) {
        n++;
        const ty = pick(TYPES), pat = pick(PATTERNS), per = R() < .75 ? 1 : 2;
        const p = {
          id: 'p' + n, code: g.id.toUpperCase() + '-' + pad(k, 3), name_en: ty[0] + ' ' + pad(n, 3), name_ar: ty[1] + ' ' + pad(n, 3),
          client: pick(db.clients).id, gov: g.id, lat: +(g.c[0] + rr(-g.r, g.r)).toFixed(5), lng: +(g.c[1] + rr(-g.r * 1.2, g.r * 1.2)).toFixed(5),
          shifts: pat.map(x => ({ s: x[0], e: x[1], n: per })), sup: pick(supsBy[g.id]).id,
          contractEnd: dayKey(now + ri(20, 600) * DAY), note_en: 'Check ID at the gate, log all visitors, patrol the perimeter every 2 hours.', note_ar: 'التحقق من الهويات عند البوابة، تسجيل كل الزوار، جولة على المحيط كل ساعتين.'
        };
        quality[p.id] = R() < .07 ? rr(48, 62) : 66 + 32 * Math.sqrt(R());
        db.posts.push(p);
        const need = p.shifts.reduce((a, s) => a + s.n, 0), have = R() < .08 ? need - 1 : need;
        for (let j = 0; j < have; j++) {
          const si = Math.min(j % p.shifts.length, p.shifts.length - 1);
          db.guards.push({ id: 'g' + db.guards.length, ...person(), phone: phone(), postId: p.id, shift: si, trained: R() < .85, licensed: R() < .8, ...(R() < .8 ? { emName: person().name_ar, emRel: ['أخ', 'زوجة', 'أب', 'أخت'][Math.floor(R() * 4)], emPhone: phone() } : {}) });
        }
      }
    });
    const ITEMS = ['uniform', 'alert', 'logbook', 'equip', 'site'];
    db.posts.forEach(p => {
      const k = R() < .06 ? 0 : ri(1, 5); let d = R() < .78 ? ri(1, 26) : ri(31, 80);
      for (let i = 0; i < k; i++) {
        const items = {}; let sum = 0;
        ITEMS.forEach(it => { const v = Math.max(1, Math.min(5, Math.round(quality[p.id] / 20 + rr(-.7, .7)))); items[it] = v; sum += v; });
        db.inspections.push({ id: uid(), postId: p.id, ts: now - d * DAY - ri(0, 8) * 36e5, items, score: Math.round(sum / 25 * 100), note: '', by: p.sup });
        d += ri(18, 40);
      }
    });
    const IT = ['intrusion', 'theft', 'fire', 'equip', 'absent', 'other'], TXT = { intrusion: 'Attempted entry at the side gate.', theft: 'Missing equipment reported by the site contact.', fire: 'Fire alarm triggered, no damage.', equip: 'Radio not working.', absent: 'Guard did not show up for the shift.', other: 'Visitor dispute at the gate.' };
    for (let i = 0; i < 70; i++) {
      const p = pick(db.posts), t = pick(IT);
      db.incidents.push({ id: uid(), postId: p.id, ts: now - ri(0, 60) * DAY - ri(0, 20) * 36e5, type: t, sev: R() < .2 ? 'high' : R() < .5 ? 'med' : 'low', text: TXT[t], status: R() < .25 ? 'open' : 'closed', by: p.sup, text_ar: INC_AR[TXT[t]] });
    }
    todayCheckins(db, R, now);
    seedExtra(db, rng(20261117), now);
    return db;
  }

  /* Field notes, hidden inspectors, spot checks and covert reports (sample only). */
  const NOTE_TXT = {
    praise: [['Arrived early and handed the shift over properly.', 'وصل مبكرًا وسلّم الوردية بشكل سليم.'], ['Handled a visitor dispute calmly.', 'تعامل بهدوء مع خلاف مع أحد الزوار.'], ['Logbook was complete and neat.', 'السجل كان مكتملًا ومرتبًا.']],
    obs: [['The gate stayed open for a few minutes during the shift change.', 'بقيت البوابة مفتوحة دقائق أثناء تبديل الوردية.'], ['Radio battery is low and there is no spare.', 'بطارية الجهاز اللاسلكي ضعيفة ولا توجد بطارية بديلة.'], ['Visitors are logged but ID is not always checked.', 'يتم تسجيل الزوار لكن لا يُتحقق من الهوية دائمًا.']],
    concern: [['Guard was asleep at the post at 3 am.', 'كان الحارس نائمًا في الموقع الساعة الثالثة فجرًا.'], ['Guard left early without a handover.', 'غادر الحارس مبكرًا دون تسليم.'], ['Supervisor raised his voice at a guard in front of visitors.', 'المشرف رفع صوته على حارس أمام الزوار.']],
    secret: [['I think my supervisor is pushing me out to make room for his relative.', 'أشعر أن مشرفي يدفعني للخروج ليُدخل قريبًا له مكاني.'], ['Shift hours were changed without telling me, only for me.', 'تغيّرت ساعات ورديتي دون إبلاغي، ولي وحدي.']]
  };
  function seedExtra(db, R, now) {
    const pick = a => a[Math.floor(R() * a.length)], ri = (a, b) => a + Math.floor(R() * (b - a + 1)), cl = v => Math.max(20, Math.min(100, Math.round(v)));
    db.inspectors = [
      { id: 'q1', alias_en: 'Falcon', alias_ar: 'الصقر', name_en: 'Ghassan Rifai', name_ar: 'غسان الرفاعي' },
      { id: 'q2', alias_en: 'Cedar', alias_ar: 'الأرز', name_en: 'Lina Yousef', name_ar: 'لينا يوسف' },
      { id: 'q3', alias_en: 'Jasmine', alias_ar: 'الياسمين', name_en: 'Maher Shaar', name_ar: 'ماهر شعار' }];
    db.notes = []; db.missions = []; db.audits = [];
    const lastScore = {}; db.inspections.slice().sort((a, b) => a.ts - b.ts).forEach(i => lastScore[i.postId] = i.score);
    const inflate = new Set([2, 9, 15].map(i => db.sups[i % db.sups.length].id));
    const gdBy = {}; db.guards.forEach(g => (gdBy[g.postId] ||= []).push(g));
    const posts = db.posts.filter(p => lastScore[p.id] != null), used = new Set();
    for (let k = 0; k < 40 && posts.length; k++) {
      const p = pick(posts); if (used.has(p.id)) continue; used.add(p.id);
      const infl = inflate.has(p.sup), sc = cl(lastScore[p.id] + (infl ? -ri(16, 28) : ri(-7, 6)));
      const items = {}; ['uniform', 'alert', 'logbook', 'equip', 'site'].forEach(it => items[it] = Math.max(1, Math.min(5, Math.round(sc / 20 + (R() - .5)))));
      db.audits.push({ id: uid(), postId: p.id, missionId: null, inspector: pick(db.inspectors).id, ts: now - ri(1, 70) * DAY, items, score: sc, fairness: infl ? (R() < .45 ? 'unfair' : 'mixed') : (R() < .85 ? 'fair' : 'mixed'), headcount: (gdBy[p.id] || []).length, note: '' });
    }
    const reasons = ['incident', 'complaint', 'bias', 'random', 'random'];
    for (let k = 0; k < 9; k++) {
      const p = pick(db.posts), done = k < 4 && db.audits[k];
      db.missions.push({ id: uid(), postId: done ? db.audits[k].postId : p.id, inspector: done ? db.audits[k].inspector : pick(db.inspectors).id, reason: reasons[k % 5], note: '', status: done ? 'done' : 'open', due: dayKey(now + ri(0, 5) * DAY), ts: now - ri(1, 6) * DAY, doneTs: done ? db.audits[k].ts : null });
      if (done) db.audits[k].missionId = db.missions[db.missions.length - 1].id;
    }
    db.verifs = [];
    const VN = [['Seen on site, it matches the report.', 'شوهد في الموقع، ويطابق البلاغ.'], ['Guard on duty says it was minor, no damage found.', 'يقول الحارس إنه كان بسيطًا ولم نجد أضرارًا.'], ['Nothing found at the site, the report is not supported.', 'لم نجد شيئًا في الموقع، والبلاغ غير مثبت.']];
    db.incidents.slice(0, 40).forEach((inc, i) => { if (i % 3) return; const v = R() < .6 ? 0 : R() < .5 ? 1 : 2; db.verifs.push({ id: uid(), kind: 'incident', refId: inc.id, postId: inc.postId, inspector: pick(db.inspectors).id, ts: Math.min(now, inc.ts + ri(1, 3) * DAY), verdict: ['confirmed', 'partial', 'denied'][v], note_en: VN[v][0], note_ar: VN[v][1] }); });
    for (let k = 0; k < 90; k++) {
      const p = pick(db.posts), gl = gdBy[p.id] || [], g = gl.length && R() < .7 ? pick(gl) : null, r = R();
      const kind = r < .4 ? 'praise' : r < .78 ? 'observation' : 'concern';
      let txt, by, vis = 'all';
      if (kind === 'concern' && R() < .3) { txt = pick(NOTE_TXT.secret); by = 'guard'; vis = 'mgmt'; }
      else {
        txt = pick(NOTE_TXT[kind === 'observation' ? 'obs' : kind]);
        const w = R(); if (w < .35) { by = pick(db.inspectors).id; vis = 'mgmt'; } else if (w < .45) { by = 'admin'; vis = 'mgmt'; } else by = p.sup;
      }
      db.notes.push({ id: uid(), postId: p.id, guardId: g ? g.id : null, ts: now - ri(0, 45) * DAY - ri(0, 20) * 36e5, kind, text_en: txt[0], text_ar: txt[1], vis, by });
    }
  }

  let db = null, mem = null;
  function load() {
    try { db = JSON.parse(localStorage.getItem(KEY)); } catch (e) { db = mem; }
    if (!db || !db.posts) db = seed();
    if (db.sample) db.incidents.forEach(i => { if (!i.text_ar && INC_AR[i.text]) i.text_ar = INC_AR[i.text]; });
    if (!db.verifs) db.verifs = [];
    if (!db.notes) { if (db.sample) seedExtra(db, rng(20261117), Date.now()); else { db.notes = []; db.missions = []; db.audits = []; db.inspectors = []; } }
    const today = dayKey(Date.now());
    if (db.sample && db.seedDay !== today) { db.checkins = db.checkins.filter(c => dayKey(c.ts) !== today); todayCheckins(db, rng(+today.replace(/-/g, '')), Date.now()); db.seedDay = today; }
    save(); return db;
  }
  function save() { mem = db; try { localStorage.setItem(KEY, JSON.stringify(db)); return true; } catch (e) { return false; } }
  function reset() { db = seed(); save(); return db; }
  function replace(next) { db = next; save(); return db; }
  function size() { try { return Math.round((localStorage.getItem(KEY) || '').length / 1024); } catch (e) { return 0; } }

  window.GP = { sync: (t, o, r) => Promise.resolve(save()), syncMany: (t, r) => Promise.resolve(save()), remote: null, GOVS, TYPES, DAY, dayKey, uid, pad, load, save, reset, replace, size, get db() { return db; } };
})();
