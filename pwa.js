if ('serviceWorker' in navigator && location.protocol === 'https:') {
  // when a new version has installed, show it once, unless someone is already typing
  let skip = !navigator.serviceWorker.controller;
  addEventListener('input', () => { skip = true; }, true);
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!skip) { skip = true; location.reload(); } });
  addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
