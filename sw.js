// The app's own files are kept on the device and opened from there, so it starts at once even on a slow server. A new build installs in the background. Data is never cached.
const V = 'pc-v15000', FILES = ['index.html', 'styles.css', 'app.js', 'i18n.js', 'data.js', 'remote.js', 'theme.js', 'pwa.js', 'config.js', 'logo-black.png', 'logo-dark.png'];
// the server may hand out an old copy of a plain address, so files without a version are asked for under a new one
const put = (c, f) => fetch(f.includes('?') ? f : f + '?b=' + V, { cache: 'reload' }).then(r => { if (!r.ok) throw new Error(f); return c.put(f, r); });
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => Promise.all(FILES.map(f => put(c, f)))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== V).map(x => caches.delete(x)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  const page = e.request.mode === 'navigate' && /\/(index\.html)?$/.test(u.pathname);
  e.respondWith(caches.open(V).then(c => c.match(page ? 'index.html' : e.request).then(m => m || fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; })
    .catch(() => c.match(e.request, { ignoreSearch: true }).then(x => x || c.match('index.html'))))));
});
