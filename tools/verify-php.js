// After the PHP version is uploaded:  node tools/verify-php.js https://sp.defensafe.com
// It behaves like a stranger on the internet (no password, no cookie) and checks that the strangers get nothing.
const SITE = (process.argv[2] || '').replace(/\/$/, '');
if (!SITE) { console.log('Usage: node tools/verify-php.js https://your-site'); process.exit(1); }
let bad = 0; const ok = (m, pass, x) => { console.log((pass ? '  ok   ' : '  FAIL ') + m + (!pass && x ? '  -> ' + x : '')); if (!pass) bad++; };
const post = (a, body, h = {}) => fetch(SITE + '/api/index.php?a=' + a, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-GP': '1', ...h }, body: JSON.stringify(body || {}), redirect: 'manual' });
(async () => {
  const home = await fetch(SITE + '/', { redirect: 'manual' }); ok('site opens over https', home.status === 200, home.status);
  const h = home.headers; ok('security headers present (CSP, no-frame, no-index, HSTS)', !!h.get('content-security-policy') && h.get('x-frame-options') === 'DENY' && !!h.get('x-robots-tag') && !!h.get('strict-transport-security'), [...h.keys()].join(','));
  ok('http redirects to https', await fetch(SITE.replace('https:', 'http:') + '/', { redirect: 'manual' }).then(r => r.status >= 300 && r.status < 400 && /^https:/.test(r.headers.get('location') || ''), () => false));
  let r = await post('load'); ok('a stranger cannot load data', r.status === 401, r.status);
  r = await post('sync', { table: 'posts', op: 'insert', row: { code: 'X', name: 'X' } }); ok('a stranger cannot write data', r.status === 401, r.status);
  r = await post('userCreate', { name: 'X', email: 'probe@example.com', password: 'Probe-Pass-12345', role: 'admin' }); ok('a stranger cannot create accounts', r.status === 401 || r.status === 403, r.status);
  r = await post('load', {}, { 'X-GP': '' }); ok('calls without the app header are refused', r.status === 403, r.status);
  r = await post('load', {}, { Origin: 'https://evil.example' }); ok('calls from another website are refused', r.status === 403, r.status);
  r = await fetch(SITE + '/api/index.php?a=load'); ok('plain GET is refused', r.status === 405, r.status);
  for (const f of ['/api/lib.php', '/api/config.php', '/api/config.sample.php', '/gp-config.php', '/schema.mysql.sql', '/database/schema.mysql.sql', '/SETUP.md', '/.htaccess']) {
    const x = await fetch(SITE + f, { redirect: 'manual' }); const t = x.status === 200 ? await x.text() : '';
    ok(f + ' is not readable from the web', x.status !== 200 || !/<\?php|CREATE TABLE|RewriteEngine|db_pass/.test(t), x.status + ' ' + t.slice(0, 40));
  }
  r = await fetch(SITE + '/api/setup.php'); const t = await r.text(); ok('setup page is closed (an admin exists) or removed', r.status === 404 || r.status === 403 || /already exists|closed/i.test(t), r.status + ' ' + t.slice(0, 80));
  r = await fetch(SITE + '/api/upgrade.php'); const tu = await r.text(); ok('upgrade page is removed or says already up to date', r.status === 404 || r.status === 403 || /Already up to date|Done\./i.test(tu), r.status + ' ' + tu.slice(0, 80));
  const bad2 = await post('login', { email: 'nobody@example.com', password: 'wrong-password-123' }); ok('wrong login is refused', bad2.status === 401 || bad2.status === 429, bad2.status);
  console.log(bad ? '\n' + bad + ' problem(s) - fix before using real data' : '\nAll good'); process.exit(bad ? 1 : 0);
})();
