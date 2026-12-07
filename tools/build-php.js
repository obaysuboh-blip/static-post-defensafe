// Builds the folder your IT uploads:  node tools/build-php.js
//   dist-php/upload-to-public-folder/   everything that goes in the public web folder (sp.defensafe.com)
//   dist-php/database/schema.mysql.sql  run once in phpMyAdmin
//   dist-php/gp-config.sample.php       copy ONE FOLDER ABOVE the public folder as gp-config.php and fill it in
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), out = path.join(root, 'dist-php'), pub = path.join(out, 'upload-to-public-folder');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(pub, 'api'), { recursive: true }); fs.mkdirSync(path.join(out, 'database'), { recursive: true });
const cp = (a, b) => fs.copyFileSync(path.join(root, a), path.join(pub, b || a));
['styles.css', 'app.js', 'i18n.js', 'data.js', 'theme.js', 'pwa.js', 'sw.js', 'manifest.webmanifest', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'icon-maskable.png', 'logo-black.png', 'logo-dark.png'].forEach(f => cp(f));
cp('php/remote.js', 'remote.js');
fs.writeFileSync(path.join(pub, 'config.js'), "// Post Command talks to its own server through api/. Nothing secret is in this file.\nwindow.GP_CONFIG = { api: 'api/index.php' };\n");
let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
html = html.replace(/<script src="https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase[^>]*><\/script>\n?/, '');
if (/supabase/i.test(html)) throw new Error('index.html still mentions supabase');
/* the server lets browsers keep css and js for a week, so each build gives changed files a new address */
const hash = s => require('crypto').createHash('sha1').update(s).digest('hex').slice(0, 10), addr = {}, REV = '2';   // never open a new address on the live site before its upload: the server would keep the old file under it (raise REV if that happens)
html = html.replace(/(src|href)="((?:styles\.css|[a-z0-9]+\.js))"/g, (m, a, f) => { addr[f] = `${f}?v=${hash(fs.readFileSync(path.join(pub, f)))}${REV}`; return `${a}="${addr[f]}"`; });
fs.writeFileSync(path.join(pub, 'index.html'), html);
/* the offline copy must be saved from the same new addresses, or the server's cache can hand it old files; a changed build also gets a new cache name */
let sw = fs.readFileSync(path.join(pub, 'sw.js'), 'utf8');
sw = sw.replace(/const V = '([^']+)'/, (m, v) => `const V = '${v}-${hash(html + ['logo-black.png', 'logo-dark.png'].map(f => hash(fs.readFileSync(path.join(pub, f)))).join(''))}'`);
for (const [f, u] of Object.entries(addr)) { if (!sw.includes(`'${f}'`)) throw new Error('sw.js does not save ' + f + ' for offline use'); sw = sw.replace(`'${f}'`, `'${u}'`); }
fs.writeFileSync(path.join(pub, 'sw.js'), sw);
['index.php', 'lib.php', 'setup.php', 'install.php', 'upgrade.php', '.htaccess'].forEach(f => cp('php/api/' + f, 'api/' + f));
cp('php/htaccess.root', '.htaccess');
fs.copyFileSync(path.join(root, 'php/schema.mysql.sql'), path.join(pub, 'api/schema.mysql.sql'));   // read by install.php, which deletes it afterwards
fs.copyFileSync(path.join(root, 'php/schema.mysql.sql'), path.join(out, 'database/schema.mysql.sql'));
fs.copyFileSync(path.join(root, 'php/api/config.sample.php'), path.join(out, 'gp-config.sample.php'));
fs.copyFileSync(path.join(root, 'php/nginx.example.conf'), path.join(out, 'nginx.example.conf'));
fs.copyFileSync(path.join(root, 'tools/upload-ftp.sh'), path.join(out, 'upload-ftp.sh'));
fs.copyFileSync(path.join(root, 'tools/verify-php.js'), path.join(out, 'verify-php.js'));
if (fs.existsSync(path.join(root, 'php/SETUP.md'))) fs.copyFileSync(path.join(root, 'php/SETUP.md'), path.join(out, 'SETUP.md'));
const n = []; (function w(d) { for (const f of fs.readdirSync(d, { withFileTypes: true })) f.isDirectory() ? w(path.join(d, f.name)) : n.push(path.relative(out, path.join(d, f.name))); })(out);
console.log('built dist-php:\n  ' + n.join('\n  '));
