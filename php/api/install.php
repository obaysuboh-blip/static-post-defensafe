<?php
// One-time page that creates the database tables, so phpMyAdmin is not needed. It needs the setup_token from the config file,
// refuses to run if the tables already exist, and deletes itself (and the schema file) when it finishes.
declare(strict_types=1);
require __DIR__ . '/lib.php';
header('Content-Type: text/html; charset=utf-8'); header('Cache-Control: no-store'); header('X-Robots-Tag: noindex');
$c = cfg(); $msg = ''; $done = false; $exists = false;
try { q('SELECT 1 FROM profiles LIMIT 1'); $exists = true; } catch (Throwable $e) { $exists = false; }
if (!$exists && ($_SERVER['REQUEST_METHOD'] ?? '') === 'POST') {
  $tok = (string) ($c['setup_token'] ?? '');
  if (strlen($tok) < 16 || !hash_equals($tok, (string) ($_POST['token'] ?? ''))) $msg = 'Wrong setup token.';
  elseif (!is_file(__DIR__ . '/schema.mysql.sql')) $msg = 'schema.mysql.sql is missing from the api folder.';
  else {
    $sql = (string) file_get_contents(__DIR__ . '/schema.mysql.sql');
    if (($c['driver'] ?? 'mysql') === 'sqlite') $sql = str_replace(') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;', ');', $sql);
    $sql = preg_replace('/^\s*--.*$/m', '', $sql);
    try { foreach (array_filter(array_map('trim', explode(";\n", $sql))) as $st) db()->exec($st); $done = true; $exists = true; @unlink(__DIR__ . '/schema.mysql.sql'); }
    catch (Throwable $e) { error_log('GP install: ' . $e->getMessage()); $msg = 'The database refused a statement: ' . $e->getMessage() . ' (nothing secret is shown here; send this text to the developer).'; }
  }
}
$e = fn($s) => htmlspecialchars((string) $s, ENT_QUOTES, 'UTF-8');
?><!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Post Command install</title></head>
<body style="font-family:system-ui,sans-serif;max-width:460px;margin:40px auto;padding:0 16px;background:#111;color:#eee">
<h1 style="font-size:22px">Post Command: create the tables</h1>
<?php if ($done): ?><p>Tables created. <b>Now delete install.php from the server</b>, then open setup.php to create the first admin.</p>
<?php elseif ($exists): ?><p>The tables already exist, so this page is closed. Please delete install.php from the server.</p>
<?php else: ?><?php if ($msg): ?><p style="color:#f88"><?= $e($msg) ?></p><?php endif; ?>
<form method="post" autocomplete="off">
<p><label>Setup token (from gp-config.php)<br><input name="token" type="password" required style="width:100%;padding:10px;box-sizing:border-box"></label></p>
<p><button style="padding:12px 20px">Create the tables</button></p></form><?php endif; ?>
</body></html>
