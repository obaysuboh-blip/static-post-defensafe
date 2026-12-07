// Admin-only user management (create, reset password, remove).
// Needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the Vercel project settings. The service key never reaches the browser.
const U = process.env.SUPABASE_URL, K = process.env.SUPABASE_SERVICE_ROLE_KEY;
const H = { apikey: K, Authorization: 'Bearer ' + K, 'Content-Type': 'application/json' };
const ROLES = ['admin', 'supervisor', 'client', 'guard', 'inspector', 'entry'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^@\s]{1,64}@[^@\s]{1,189}\.[^@\s]{2,}$/;

const pwProblem = (pw, email) => {
  if (typeof pw !== 'string' || pw.length < 12 || pw.length > 128) return 'Password must be 12 to 128 characters';
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw) || /^(.)\1+$/.test(pw)) return 'Password needs letters and numbers';
  const local = String(email || '').split('@')[0].toLowerCase();
  if (local.length > 2 && pw.toLowerCase().includes(local)) return 'Password must not contain the name from the email';
  return '';
};

async function who(req) {
  const tok = (req.headers.authorization || '').replace(/^Bearer /, '');
  if (!tok) return null;
  const r = await fetch(U + '/auth/v1/user', { headers: { apikey: K, Authorization: 'Bearer ' + tok } });
  if (!r.ok) return null;
  const u = await r.json();
  if (!u || !UUID.test(u.id || '')) return null;
  const p = await fetch(U + '/rest/v1/profiles?id=eq.' + u.id + '&select=role', { headers: H }).then(x => x.json()).catch(() => null);
  return p && p[0] && p[0].role === 'admin' ? u : null;
}
const log = (actor, action, target, detail) =>
  fetch(U + '/rest/v1/audit_log', { method: 'POST', headers: { ...H, Prefer: 'return=minimal' }, body: JSON.stringify({ actor, action, target, detail: detail || null }) }).catch(() => { });

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (!U || !K) return res.status(500).json({ error: 'Server is not configured' });
  const me = await who(req);
  if (!me) return res.status(403).json({ error: 'Not allowed' });
  let b = req.body; if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } } b = b && typeof b === 'object' ? b : {};
  try {
    if (req.method === 'POST') {
      const email = String(b.email || '').trim().toLowerCase(), name = String(b.name || '').trim(), role = b.role;
      if (!EMAIL.test(email) || !name || name.length > 120 || !ROLES.includes(role)) return res.status(400).json({ error: 'Check the name, email and role' });
      const bad = pwProblem(b.password, email); if (bad) return res.status(400).json({ error: bad });
      for (const k of ['client_id', 'guard_id']) if (b[k] && !UUID.test(b[k])) return res.status(400).json({ error: 'Invalid link' });
      const c = await fetch(U + '/auth/v1/admin/users', { method: 'POST', headers: H, body: JSON.stringify({ email, password: b.password, email_confirm: true }) });
      const cu = await c.json();
      if (!c.ok) return res.status(400).json({ error: /already|registered|exists/i.test(cu.msg || cu.message || '') ? 'This email already has an account' : 'Could not create the account' });
      const pr = await fetch(U + '/rest/v1/profiles', { method: 'POST', headers: { ...H, Prefer: 'return=minimal' }, body: JSON.stringify({
        id: cu.id, name, email, role, phone: String(b.phone || '').slice(0, 30) || null, gov: String(b.gov || '').slice(0, 20) || null,
        alias: role === 'inspector' ? (String(b.alias || '').slice(0, 60) || null) : null, client_id: role === 'client' ? b.client_id || null : null, guard_id: role === 'guard' ? b.guard_id || null : null }) });
      if (!pr.ok) { await fetch(U + '/auth/v1/admin/users/' + cu.id, { method: 'DELETE', headers: H }); return res.status(400).json({ error: 'Could not save the profile' }); }
      await log(me.id, 'user_create', cu.id, { role, email });
      return res.status(200).json({ id: cu.id });
    }
    if (req.method === 'PATCH') {
      if (!UUID.test(b.id || '')) return res.status(400).json({ error: 'Invalid account' });
      const bad = pwProblem(b.password, ''); if (bad) return res.status(400).json({ error: bad });
      const r = await fetch(U + '/auth/v1/admin/users/' + b.id, { method: 'PUT', headers: H, body: JSON.stringify({ password: b.password }) });
      if (r.ok) await log(me.id, 'password_reset', b.id);
      return res.status(r.ok ? 200 : 400).json(r.ok ? { ok: true } : { error: 'Could not change the password' });
    }
    if (req.method === 'DELETE') {
      if (!UUID.test(b.id || '') || b.id === me.id) return res.status(400).json({ error: 'You cannot remove yourself' });
      const t = await fetch(U + '/rest/v1/profiles?id=eq.' + b.id + '&select=role', { headers: H }).then(x => x.json()).catch(() => []);
      if (t && t[0] && t[0].role === 'admin') {
        const n = await fetch(U + '/rest/v1/profiles?role=eq.admin&select=id', { headers: H }).then(x => x.json()).catch(() => []);
        if (!Array.isArray(n) || n.length < 2) return res.status(400).json({ error: 'There must always be one admin' });
      }
      const r = await fetch(U + '/auth/v1/admin/users/' + b.id, { method: 'DELETE', headers: H });
      if (r.ok) await log(me.id, 'user_delete', b.id);
      return res.status(r.ok ? 200 : 400).json(r.ok ? { ok: true } : { error: 'Could not remove the account' });
    }
    res.setHeader('Allow', 'POST, PATCH, DELETE'); return res.status(405).json({ error: 'Method not allowed' });
  } catch (e) { return res.status(500).json({ error: 'Server error' }); }
};
