/* Runs before the page paints so there is no flash of the wrong theme. Light unless the person chose dark. */
try { document.documentElement.dataset.theme = localStorage.getItem('gp.theme') || 'light'; } catch (e) { document.documentElement.dataset.theme = 'light'; }
