<?php
// One-time page: adds the missing shift and late-send columns to the existing checkins table (no data is touched). Needs the setup_token from
// the config file, does nothing if the columns already exist, and deletes itself when it finishes.
declare(strict_types=1);
require __DIR__ . '/lib.php';
header('Content-Type: text/html; charset=utf-8'); header('Cache-Control: no-store'); header('X-Robots-Tag: noindex');
$c = cfg(); $msg = ''; $done = false; $has = false;
try { q('SELECT end_ts, end_lat, end_lng, end_dist, end_ok, end_auto, late, end_late FROM checkins LIMIT 1'); $has = true; } catch (Throwable $e) { $has = false; }
if (!$has && ($_SERVER['REQUEST_METHOD'] ?? '') === 'POST') {
  $tok = (string) ($c['setup_token'] ?? '');
  if (strlen($tok) < 16 || !hash_equals($tok, (string) ($_POST['token'] ?? ''))) $msg = 'Wrong setup token.';
  else {
    try {
      foreach (['end_ts BIGINT', 'end_lat DOUBLE', 'end_lng DOUBLE', 'end_dist DOUBLE', 'end_ok TINYINT', 'end_auto TINYINT', 'late TINYINT', 'end_late TINYINT'] as $col) {
        $name = explode(' ', $col)[0];
        try { q("SELECT $name FROM checkins LIMIT 1"); } catch (Throwable $e) { db()->exec("ALTER TABLE checkins ADD COLUMN $col"); }
      }
      $done = true; $has = true; @unlink(__FILE__);
    } catch (Throwable $e) { error_log('GP upgrade: ' . $e->getMessage()); $msg = 'The database refused a statement: ' . $e->getMessage() . ' (nothing secret is shown here; send this text to the developer).'; }
  }
}
$e = fn($s) => htmlspecialchars((string) $s, ENT_QUOTES, 'UTF-8');
?><!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Post Command upgrade</title></head>
<body style="font-family:system-ui,sans-serif;max-width:460px;margin:40px auto;padding:0 16px;background:#111;color:#eee">
<h1 style="font-size:22px">Post Command: upgrade the check-in table</h1>
<?php if ($done): ?><p>Done. The columns were added. This page deleted itself; if it is still on the server, delete upgrade.php.</p>
<?php elseif ($has): ?><p>Already up to date. Please delete upgrade.php from the server.</p>
<?php else: ?><?php if ($msg): ?><p style="color:#f88"><?= $e($msg) ?></p><?php endif; ?>
<form method="post" autocomplete="off">
<p><label>Setup token (from api/config.php)<br><input name="token" type="password" required style="width:100%;padding:10px;box-sizing:border-box"></label></p>
<p><button style="padding:12px 20px">Upgrade the table</button></p></form><?php endif; ?>
</body></html>
