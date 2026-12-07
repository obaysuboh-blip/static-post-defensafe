<?php
// One-time page that creates the FIRST admin. It refuses to run once any admin exists, and it needs the setup_token from the config file.
declare(strict_types=1);
require __DIR__ . '/lib.php';
header('Content-Type: text/html; charset=utf-8'); header('Cache-Control: no-store'); header('X-Robots-Tag: noindex');
$c = cfg(); $msg = ''; $done = false;
$has = (int) q("SELECT COUNT(*) c FROM profiles WHERE role = 'admin'")[0]['c'] > 0;
if (!$has && ($_SERVER['REQUEST_METHOD'] ?? '') === 'POST') {
  $tok = (string) ($c['setup_token'] ?? ''); $email = strtolower(trim((string) ($_POST['email'] ?? ''))); $name = trim((string) ($_POST['name'] ?? ''));
  if (strlen($tok) < 16 || !hash_equals($tok, (string) ($_POST['token'] ?? ''))) $msg = 'Wrong setup token.';
  elseif (!preg_match('/^[^@\s]{1,64}@[^@\s]{1,120}\.[^@\s]{2,}$/', $email) || $name === '') $msg = 'Check the name and email.';
  elseif (($p = pwProblem($_POST['password'] ?? null, $email)) !== '') $msg = $p;
  else {
    x('INSERT INTO profiles(id,name,email,pass_hash,role,created_at) VALUES (?,?,?,?,?,?)', [uuid(), $name, $email, password_hash((string) $_POST['password'], PASSWORD_DEFAULT), 'admin', nowMs()]);
    $done = true; $has = true;
  }
}
$e = fn($s) => htmlspecialchars((string) $s, ENT_QUOTES, 'UTF-8');
?><!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Post Command setup</title></head>
<body style="font-family:system-ui,sans-serif;max-width:420px;margin:40px auto;padding:0 16px;background:#111;color:#eee">
<h1 style="font-size:22px">Post Command setup</h1>
<?php if ($done): ?><p>Admin account created. <b>Now delete setup.php from the server</b>, then sign in at the main page.</p>
<?php elseif ($has): ?><p>An admin already exists. This page is closed. Please delete setup.php from the server.</p>
<?php else: ?><?php if ($msg): ?><p style="color:#f88"><?= $e($msg) ?></p><?php endif; ?>
<form method="post" autocomplete="off">
<p><label>Setup token (from gp-config.php)<br><input name="token" type="password" required style="width:100%;padding:10px;box-sizing:border-box"></label></p>
<p><label>Your name<br><input name="name" required style="width:100%;padding:10px;box-sizing:border-box"></label></p>
<p><label>Email<br><input name="email" type="email" required style="width:100%;padding:10px;box-sizing:border-box"></label></p>
<p><label>Password (12+ characters, letters and numbers)<br><input name="password" type="password" required minlength="12" style="width:100%;padding:10px;box-sizing:border-box"></label></p>
<p><button style="padding:12px 20px">Create admin</button></p></form><?php endif; ?>
</body></html>
