<?php
// Post Command server library. Needs PHP 8.0+ and PDO (MySQL/MariaDB; SQLite is used only for tests).
// Every role rule that Supabase enforced inside the database is enforced here, on the server, for every request.
declare(strict_types=1);

if (!function_exists('mb_strlen')) { function mb_strlen($s) { return (int) preg_match_all('/./su', (string) $s); } }   // hosts without mbstring

/* ---------- basics ---------- */
function out($data, int $code = 200): void {
  http_response_code($code);
  header('Content-Type: application/json; charset=utf-8');
  header('Cache-Control: no-store');
  header('X-Content-Type-Options: nosniff');
  $body = json_encode($data, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE | JSON_PRESERVE_ZERO_FRACTION);
  // the full list is large; compress it so it arrives quickly on a weak connection
  if (strlen($body) > 2000 && function_exists('gzencode') && !ini_get('zlib.output_compression') && str_contains($_SERVER['HTTP_ACCEPT_ENCODING'] ?? '', 'gzip')) {
    header('Content-Encoding: gzip'); header('Vary: Accept-Encoding'); $body = gzencode($body, 5);
  }
  echo $body;
  exit;
}
function fail(int $code, string $msg): void { out(['error' => $msg], $code); }
class Deny extends Exception { public int $httpCode; public function __construct(string $m, int $c = 400) { parent::__construct($m); $this->httpCode = $c; } }

function cfg(): array {
  static $c = null;
  if ($c !== null) return $c;
  $paths = [];
  if (getenv('GP_CONFIG')) $paths[] = (string) getenv('GP_CONFIG');
  $home = $_SERVER['HOME'] ?? getenv('HOME');
  if (is_string($home) && $home !== '') $paths[] = rtrim($home, '/') . '/gp-config.php';   // best place: the account's home folder, outside every web folder
  $paths[] = dirname(__DIR__, 2) . '/gp-config.php';   // or one folder above the public web folder
  $paths[] = dirname(__DIR__, 3) . '/gp-config.php';
  $paths[] = __DIR__ . '/config.php';                  // fallback, blocked from the web by .htaccess
  foreach ($paths as $p) { if (is_file($p)) { $r = require $p; if (is_array($r)) { $c = $r; return $c; } } }
  fail(500, 'Server is not configured');
  return [];
}
function db(): PDO {
  static $pdo = null;
  if ($pdo) return $pdo;
  $c = cfg();
  try {
    if (($c['driver'] ?? 'mysql') === 'sqlite') {
      $pdo = new PDO('sqlite:' . $c['path']);
      $pdo->exec('PRAGMA foreign_keys=ON');
    } else {
      $pdo = new PDO('mysql:host=' . ($c['db_host'] ?? 'localhost') . ';dbname=' . $c['db_name'] . ';charset=utf8mb4', $c['db_user'], $c['db_pass'], [PDO::ATTR_EMULATE_PREPARES => false]);
    }
    $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
    $pdo->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);
  } catch (Throwable $e) { error_log('GP db: ' . $e->getMessage()); fail(500, 'Database is not reachable'); }
  return $pdo;
}
function q(string $sql, array $p = []): array { $s = db()->prepare($sql); $s->execute($p); return $s->fetchAll(); }
function x(string $sql, array $p = []): int { $s = db()->prepare($sql); $s->execute($p); return $s->rowCount(); }
function nowMs(): int { return (int) round(microtime(true) * 1000); }
function uuid(): string {
  $b = random_bytes(16); $b[6] = chr((ord($b[6]) & 0x0f) | 0x40); $b[8] = chr((ord($b[8]) & 0x3f) | 0x80); $h = bin2hex($b);
  return substr($h, 0, 8) . '-' . substr($h, 8, 4) . '-' . substr($h, 12, 4) . '-' . substr($h, 16, 4) . '-' . substr($h, 20);
}
function isId($v): bool { return is_string($v) && preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i', $v) === 1; }
function body(): array {
  $raw = file_get_contents('php://input', false, null, 0, 12000000);
  $j = json_decode($raw === false ? '' : $raw, true);
  return is_array($j) ? $j : [];
}
function secure(): bool { return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https'); }
function logAct(?string $actor, string $action, ?string $target, $detail = null): void {
  try { x('INSERT INTO audit_log(id,ts,actor,action,target,detail) VALUES (?,?,?,?,?,?)', [uuid(), nowMs(), $actor, $action, $target, $detail === null ? null : json_encode($detail, JSON_UNESCAPED_UNICODE)]); } catch (Throwable $e) { error_log('GP log: ' . $e->getMessage()); }
}

/* ---------- passwords ---------- */
function pwProblem($pw, string $email = ''): string {
  if (!is_string($pw) || strlen($pw) < 12 || strlen($pw) > 128) return 'Password must be 12 to 128 characters';
  if (!preg_match('/[A-Za-z]/', $pw) || !preg_match('/\d/', $pw) || preg_match('/^(.)\1+$/su', $pw)) return 'Password needs letters and numbers';
  $local = strtolower(explode('@', $email)[0]);
  if (strlen($local) > 2 && str_contains(strtolower($pw), $local)) return 'Password must not contain the name from the email';
  return '';
}

/* ---------- sessions and login ---------- */
const COOKIE = 'gp_s';
const PROFILE_COLS = 'id,name,email,phone,gov,role,alias,client_id,guard_id,created_at';

function cookiePath(): string { $d = rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/api/index.php')), '/'); return $d . '/'; }
function startSession(string $uid): void {
  $t = bin2hex(random_bytes(32)); $n = nowMs();
  x('INSERT INTO sessions(token_hash,user_id,created_at,last_seen) VALUES (?,?,?,?)', [hash('sha256', $t), $uid, $n, $n]);
  setcookie(COOKIE, $t, ['expires' => 0, 'path' => cookiePath(), 'secure' => secure(), 'httponly' => true, 'samesite' => 'Strict']);
}
function endSession(): void {
  $t = $_COOKIE[COOKIE] ?? '';
  if (is_string($t) && $t !== '') x('DELETE FROM sessions WHERE token_hash = ?', [hash('sha256', $t)]);
  setcookie(COOKIE, '', ['expires' => 1, 'path' => cookiePath(), 'secure' => secure(), 'httponly' => true, 'samesite' => 'Strict']);
}
/** The signed-in user, or null. Enforces idle time (30 min; guards 8 h) and a 12 h absolute limit. */
function me(): ?array {
  static $m = false;
  if ($m !== false) return $m;
  $m = null;
  $t = $_COOKIE[COOKIE] ?? '';
  if (!is_string($t) || !preg_match('/^[0-9a-f]{64}$/', $t)) return null;
  $h = hash('sha256', $t);
  $r = q('SELECT s.created_at AS sc, s.last_seen AS ls, ' . implode(',', array_map(fn($c) => 'p.' . $c, explode(',', PROFILE_COLS))) . ' FROM sessions s JOIN profiles p ON p.id = s.user_id WHERE s.token_hash = ?', [$h]);
  if (!$r) return null;
  $u = $r[0]; $n = nowMs();
  $idle = ($u['role'] === 'guard' ? 8 * 3600 : 1800) * 1000;
  if ($n - (int) $u['ls'] > $idle || $n - (int) $u['sc'] > 12 * 3600 * 1000) { x('DELETE FROM sessions WHERE token_hash = ?', [$h]); return null; }
  if ($n - (int) $u['ls'] > 30000) x('UPDATE sessions SET last_seen = ? WHERE token_hash = ?', [$n, $h]);
  unset($u['sc'], $u['ls']);
  $u['guard_post'] = null;
  if ($u['guard_id']) { $g = q('SELECT post_id FROM guards WHERE id = ?', [$u['guard_id']]); $u['guard_post'] = $g ? $g[0]['post_id'] : null; }
  $m = $u;
  return $m;
}
function needMe(): array { $u = me(); if (!$u) fail(401, 'session'); return $u; }

function throttleKeys(string $email): array { return ['e:' . strtolower($email), 'i:' . ($_SERVER['REMOTE_ADDR'] ?? '?')]; }
function login(string $email, string $pw): void {
  $email = strtolower(trim($email));
  $since = nowMs() - 15 * 60000;
  [$ke, $ki] = throttleKeys($email);
  if ((int) q('SELECT COUNT(*) c FROM login_attempts WHERE k = ? AND ts > ?', [$ke, $since])[0]['c'] >= 5 || (int) q('SELECT COUNT(*) c FROM login_attempts WHERE k = ? AND ts > ?', [$ki, $since])[0]['c'] >= 40)
    fail(429, 'Too many attempts. Wait 15 minutes.');
  $r = q('SELECT id, pass_hash FROM profiles WHERE email = ?', [$email]);
  static $dummy = '$2y$12$JQoqnriHvg.p0N5OXHvt6e7BvnGQr6FlwpZddeomV6P5aarfLpq/S';
  $ok = password_verify($pw, $r ? $r[0]['pass_hash'] : $dummy) && (bool) $r;
  if (!$ok) { $n = nowMs(); x('INSERT INTO login_attempts(k,ts) VALUES (?,?)', [$ke, $n]); x('INSERT INTO login_attempts(k,ts) VALUES (?,?)', [$ki, $n]); fail(401, 'Wrong email or password'); }
  x('DELETE FROM login_attempts WHERE k = ?', [$ke]);
  x('DELETE FROM login_attempts WHERE ts < ?', [nowMs() - 86400000]);
  x('DELETE FROM sessions WHERE created_at < ?', [nowMs() - 86400000]);
  if (random_int(1, 50) === 1) x('UPDATE checkins SET photo = NULL WHERE ts < ? AND photo IS NOT NULL', [nowMs() - 30 * 86400000]);   // selfies are kept 30 days, the check-in record stays
  startSession($r[0]['id']);
  if (password_needs_rehash($r[0]['pass_hash'], PASSWORD_DEFAULT)) x('UPDATE profiles SET pass_hash = ? WHERE id = ?', [password_hash($pw, PASSWORD_DEFAULT), $r[0]['id']]);
}

/* ---------- tables: every column, its type, and what the browser may write ----------
   id uuid | s:N text (max N chars) | i[:min..max] int | f float | b bool | j json | d date | t time (ms) | p:N photo (max N chars) | e:a|b|c choice
   flags after the last colon: r required, S set by the server only                                                     */
const SPEC = [
  'clients' => ['id' => 'id', 'name' => 's:190:r', 'created_at' => 't:S'],
  'posts' => ['id' => 'id', 'code' => 's:64:r', 'name' => 's:190:r', 'client_id' => 'id', 'gov' => 's:40', 'lat' => 'f', 'lng' => 'f', 'shifts' => 'j:r', 'supervisor_id' => 'id', 'contract_end' => 'd', 'note' => 's:2000', 'created_at' => 't:S'],
  'guards' => ['id' => 'id', 'name' => 's:200:r', 'phone' => 's:40', 'post_id' => 'id:r', 'shift' => 'i:0..9', 'trained' => 'b', 'licensed' => 'b', 'photo' => 'p:250000', 'phone2' => 's:40', 'area' => 's:120', 'start_date' => 'd', 'status' => 'e:active|leave|suspended|left', 'trained_on' => 'd', 'licensed_on' => 'd', 'skills' => 's:500', 'em_name' => 's:200', 'em_rel' => 's:60', 'em_phone' => 's:40', 'created_at' => 't:S'],
  'inspections' => ['id' => 'id', 'post_id' => 'id:r', 'ts' => 't', 'items' => 'j', 'score' => 'i:0..100:r', 'note' => 's:4000', 'photo' => 'p:800000', 'has_photo' => 'b:S', 'by_user' => 'id:S'],
  'checkins' => ['id' => 'id', 'post_id' => 'id:r', 'guard_id' => 'id', 'shift' => 'i:0..9', 'ts' => 't', 'lat' => 'f', 'lng' => 'f', 'acc' => 'f', 'dist' => 'f:S', 'ok' => 'b:S', 'photo' => 'p:400000', 'by_user' => 'id:S', 'end_ts' => 't:S', 'end_lat' => 'f:S', 'end_lng' => 'f:S', 'end_dist' => 'f:S', 'end_ok' => 'b:S', 'end_auto' => 'b:S', 'late' => 'b:S', 'end_late' => 'b:S'],
  'incidents' => ['id' => 'id', 'post_id' => 'id:r', 'ts' => 't', 'type' => 's:60:r', 'sev' => 'e:low|med|high:r', 'text' => 's:4000:r', 'status' => 'e:open|closed', 'by_user' => 'id:S'],
  'notes' => ['id' => 'id', 'post_id' => 'id:r', 'guard_id' => 'id', 'ts' => 't', 'kind' => 'e:praise|observation|concern:r', 'text' => 's:4000:r', 'vis' => 'e:all|mgmt', 'by_user' => 'id:S'],
  'missions' => ['id' => 'id', 'post_id' => 'id:r', 'inspector_id' => 'id:r', 'reason' => 'e:incident|complaint|bias|random:r', 'note' => 's:2000', 'status' => 'e:open|done', 'due' => 'd', 'ts' => 't', 'done_ts' => 't'],
  'audits' => ['id' => 'id', 'post_id' => 'id:r', 'mission_id' => 'id', 'inspector_id' => 'id:r', 'ts' => 't', 'items' => 'j', 'score' => 'i:0..100:r', 'fairness' => 'e:fair|mixed|unfair', 'verdict' => 'e:confirmed|partial|denied', 'headcount' => 'i:0..100000', 'note' => 's:4000', 'photo' => 'p:800000'],
  'verifications' => ['id' => 'id', 'kind' => 's:20', 'ref_id' => 'id', 'post_id' => 'id:r', 'inspector_id' => 'id:r', 'ts' => 't', 'verdict' => 'e:confirmed|partial|denied:r', 'note' => 's:4000', 'photo' => 'p:800000'],
  'guard_pay' => ['guard_id' => 'id:r', 'salary' => 'f', 'currency' => 's:6'],
];
const DEFAULTS = [
  'posts' => ['shifts' => []], 'guards' => ['shift' => 0, 'trained' => false, 'licensed' => false, 'status' => 'active'],
  'incidents' => ['status' => 'open'], 'notes' => ['vis' => 'all'], 'missions' => ['status' => 'open'], 'audits' => ['fairness' => 'mixed'],
  'verifications' => ['kind' => 'incident'], 'guard_pay' => ['currency' => 'USD'],
];
const READ_SKIP = ['inspections' => ['photo'], 'checkins' => ['photo'], 'audits' => ['photo'], 'verifications' => ['photo'], 'clients' => ['created_at'], 'posts' => ['created_at'], 'guards' => ['created_at']];
const LITE_GUARD = ['id', 'name', 'post_id', 'shift', 'photo', 'trained', 'licensed', 'status'];   // what a covert inspector may see of a guard

function colInfo(string $spec): array { $p = explode(':', $spec); $flags = in_array(end($p), ['r', 'S'], true) && count($p) > 1 ? array_pop($p) : ''; return [$p[0], $p[1] ?? '', $flags]; }
function parseTs($v): ?int {
  if ($v === null || $v === '') return null;
  if (is_int($v) || is_float($v)) return (int) $v;
  if (is_string($v)) { try { return (int) (new DateTimeImmutable($v))->format('Uv'); } catch (Throwable $e) { throw new Deny('Bad time'); } }
  throw new Deny('Bad time');
}
/** Validate and convert one client row for table $t. Returns column => database value. Throws Deny with a plain message. */
function clean(string $t, array $row, bool $insert): array {
  $out = [];
  foreach (SPEC[$t] as $col => $spec) {
    [$ty, $par, $fl] = colInfo($spec);
    if ($fl === 'S') continue;
    $has = array_key_exists($col, $row);
    if (!$has) {
      if (!$insert) continue;
      if (array_key_exists($col, DEFAULTS[$t] ?? [])) $v = DEFAULTS[$t][$col]; elseif ($fl === 'r' && $col !== 'id') throw new Deny("Missing $col"); else continue;
    } else $v = $row[$col];
    if ($v === null || $v === '') {
      if ($col === 'id') continue;
      if (array_key_exists($col, DEFAULTS[$t] ?? [])) $v = DEFAULTS[$t][$col];
      elseif ($fl === 'r') throw new Deny("Missing $col");
      else { $out[$col] = null; continue; }
    }
    switch ($ty) {
      case 'id': if (!isId($v)) throw new Deny("Bad $col"); $out[$col] = strtolower($v); break;
      case 's': if (!is_string($v) && !is_numeric($v)) throw new Deny("Bad $col"); $v = (string) $v; if (mb_strlen($v) > (int) $par) throw new Deny("$col is too long"); $out[$col] = $v; break;
      case 'i': if (!is_numeric($v) || (float) $v != floor((float) $v)) throw new Deny("Bad $col"); [$lo, $hi] = $par !== '' ? array_map('intval', explode('..', $par)) : [-2147483648, 2147483647]; if ((int) $v < $lo || (int) $v > $hi) throw new Deny("$col is out of range"); $out[$col] = (int) $v; break;
      case 'f': if (!is_numeric($v) || !is_finite((float) $v)) throw new Deny("Bad $col"); $out[$col] = (float) $v; break;
      case 'b': $out[$col] = ($v === true || $v === 1 || $v === '1' || $v === 'true') ? 1 : 0; break;
      case 'j': $s = json_encode($v, JSON_UNESCAPED_UNICODE); if ($s === false || strlen($s) > 30000) throw new Deny("Bad $col"); $out[$col] = $s; break;
      case 'd': if (!is_string($v) || !preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $v, $m) || !checkdate((int) $m[2], (int) $m[3], (int) $m[1])) throw new Deny("Bad date in $col"); $out[$col] = $v; break;
      case 't': $out[$col] = parseTs($v); break;
      case 'p': if (!is_string($v) || strlen($v) >= (int) $par || !preg_match('#^data:image/(jpeg|png|webp);base64,#', $v, $m)) throw new Deny('Photo must be a small JPEG, PNG or WebP'); $b = substr($v, strlen($m[0])); if ($b === '' || strspn($b, 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=') !== strlen($b)) throw new Deny('Photo is not valid'); $out[$col] = $v; break;
      case 'e': if (!in_array($v, explode('|', $par), true)) throw new Deny("Bad $col"); $out[$col] = $v; break;
    }
  }
  if ($t === 'posts') {
    $la = $out['lat'] ?? null; $lo = $out['lng'] ?? null;
    if (($la === null) !== ($lo === null)) throw new Deny('Give both latitude and longitude');
    if ($la !== null && ($la < 32 || $la > 37.5 || $lo < 35.5 || $lo > 42.5)) throw new Deny('The pin is outside Syria');
  }
  return $out;
}
/** database row -> what the browser receives */
function shape(string $t, array $r): array {
  $o = [];
  foreach ($r as $col => $v) {
    $spec = SPEC[$t][$col] ?? null; if ($spec === null) { $o[$col] = $v; continue; }
    [$ty] = colInfo($spec);
    if ($v === null) { $o[$col] = $ty === 'b' ? false : null; continue; }
    $o[$col] = match ($ty) { 'i', 't' => (int) $v, 'f' => (float) $v, 'b' => (bool) $v, 'j' => json_decode((string) $v, true), default => (string) $v };
  }
  return $o;
}
function cols(string $t, array $only = []): string {
  $c = array_keys(SPEC[$t]);
  $skip = READ_SKIP[$t] ?? [];
  $c = array_values(array_filter($c, fn($x) => !in_array($x, $skip, true)));
  if ($t === 'guards' || $t === 'posts' || $t === 'clients') $c = array_values(array_diff($c, ['created_at']));
  if ($only) $c = array_values(array_intersect($c, $only));
  return implode(',', $c);
}

/* ---------- who may see which posts ---------- */
/** SQL that limits $col (a post-id column) to the posts this user can see. Returns [sql, params]. */
function scope(array $u, string $col): array {
  switch ($u['role']) {
    case 'admin': case 'inspector': return ['1=1', []];
    case 'supervisor': return ["$col IN (SELECT id FROM posts WHERE supervisor_id = ?)", [$u['id']]];
    case 'client': return $u['client_id'] ? ["$col IN (SELECT id FROM posts WHERE client_id = ?)", [$u['client_id']]] : ['0=1', []];
    case 'guard': return $u['guard_post'] ? ["$col = ?", [$u['guard_post']]] : ['0=1', []];
  }
  return ['0=1', []];
}
function canSee(array $u, string $postId): bool { [$s, $p] = scope($u, 'id'); return (bool) q("SELECT 1 FROM posts WHERE id = ? AND $s", array_merge([$postId], $p)); }
function is_(array $u, string ...$roles): bool { return in_array($u['role'], $roles, true); }

/* ---------- reading ---------- */
function readTable(string $t, array $u): array {
  $r = $u['role'];
  $w = '0=1'; $p = []; $order = 'id'; $c = cols($t);
  switch ($t) {
    case 'posts': if ($r === 'entry') $w = '1=1'; else [$w, $p] = scope($u, 'id'); $order = 'code'; break;
    case 'clients': if (is_($u, 'admin', 'entry')) $w = '1=1'; else { [$s, $sp] = scope($u, 'id'); $w = "id IN (SELECT client_id FROM posts WHERE client_id IS NOT NULL AND $s)"; $p = $sp; } $order = 'name'; break;
    case 'guards':
      if (is_($u, 'admin', 'entry')) $w = '1=1';
      elseif ($r === 'supervisor') [$w, $p] = scope($u, 'post_id');
      elseif ($r === 'guard') { $w = 'id = ?'; $p = [$u['guard_id'] ?? '-']; }
      elseif ($r === 'inspector') { $w = '1=1'; $c = cols('guards', LITE_GUARD); }
      break;
    case 'inspections': if (is_($u, 'admin', 'supervisor', 'client')) { [$s, $sp] = scope($u, 'post_id'); $w = "$s AND ts >= ?"; $p = array_merge($sp, [nowMs() - 400 * 86400000]); } $order = 'ts, id'; break;
    case 'checkins': { [$s, $sp] = scope($u, 'post_id'); $w = "$s AND ts >= ?"; $p = array_merge($sp, [nowMs() - 2 * 86400000]); if ($r === 'guard') { $w .= ' AND by_user = ?'; $p[] = $u['id']; } $order = 'ts, id'; break; }
    case 'incidents': [$w, $p] = scope($u, 'post_id'); $order = 'ts, id'; break;
    case 'notes':
      if ($r === 'admin') $w = '1=1';
      elseif ($r === 'supervisor') { [$s, $sp] = scope($u, 'post_id'); $w = "vis = 'all' AND $s"; $p = $sp; }
      elseif (is_($u, 'inspector', 'guard')) { $w = 'by_user = ?'; $p = [$u['id']]; }
      $order = 'ts, id'; break;
    case 'missions': case 'audits': case 'verifications':
      if ($r === 'admin') $w = '1=1'; elseif ($r === 'inspector') { $w = 'inspector_id = ?'; $p = [$u['id']]; } $order = 'ts, id'; break;
    case 'guard_pay': if (is_($u, 'admin', 'entry')) $w = '1=1'; $order = 'guard_id'; $c = cols('guard_pay'); break;
  }
  if ($w === '0=1') return [];
  return array_map(fn($row) => shape($t, $row), q("SELECT $c FROM $t WHERE $w ORDER BY $order", $p));
}
/** The one super admin: the first management account ever created. Nobody else can give roles, and nobody can change or remove this account. */
function ownerId(): ?string { $r = q("SELECT id FROM profiles WHERE role = 'admin' ORDER BY created_at, id LIMIT 1"); return $r ? $r[0]['id'] : null; }
function readProfiles(array $u): array {
  $c = PROFILE_COLS;
  if ($u['role'] === 'admin') $rows = q("SELECT $c FROM profiles ORDER BY name");
  elseif (is_($u, 'supervisor')) $rows = q("SELECT $c FROM profiles WHERE id = ? OR role = 'supervisor' ORDER BY name", [$u['id']]);
  else $rows = q("SELECT $c FROM profiles WHERE id = ?", [$u['id']]);
  $own = ownerId();
  return array_map(fn($r) => ['owner' => $r['id'] === $own, 'id' => $r['id'], 'name' => $r['name'], 'email' => $r['email'], 'phone' => $r['phone'], 'gov' => $r['gov'], 'role' => $r['role'], 'alias' => $r['alias'], 'client_id' => $r['client_id'], 'guard_id' => $r['guard_id']], $rows);
}

/* ---------- writing ---------- */
function distM(float $la1, float $ln1, float $la2, float $ln2): float {
  $a = sin(deg2rad($la1 - $la2) / 2) ** 2 + cos(deg2rad($la2)) * cos(deg2rad($la1)) * sin(deg2rad($ln1 - $ln2) / 2) ** 2;
  return 6371000 * 2 * asin(sqrt($a));
}
function exists(string $t, string $key, string $id): ?array { $r = q("SELECT * FROM $t WHERE $key = ?", [$id]); return $r ? $r[0] : null; }

/** who may INSERT into table $t this row */
function mayInsert(string $t, array $u, array $c): bool {
  $r = $u['role'];
  switch ($t) {
    case 'clients': case 'posts': case 'guards': case 'guard_pay': return is_($u, 'admin', 'entry');
    case 'inspections': return is_($u, 'admin', 'supervisor') && canSee($u, $c['post_id']);
    case 'checkins': return is_($u, 'admin', 'supervisor', 'guard') && canSee($u, $c['post_id']);
    case 'incidents': return is_($u, 'admin', 'supervisor', 'client', 'guard', 'inspector') && canSee($u, $c['post_id']);
    case 'notes':
      if ($r === 'admin') return true;
      if ($r === 'supervisor') return ($c['vis'] ?? 'all') === 'all' && canSee($u, $c['post_id']);
      if ($r === 'guard') return ($c['kind'] ?? '') === 'concern' && ($c['vis'] ?? '') === 'mgmt' && canSee($u, $c['post_id']);
      if ($r === 'inspector') return ($c['vis'] ?? '') === 'mgmt';
      return false;
    case 'missions': return $r === 'admin';
    case 'audits': case 'verifications': return $r === 'admin' || ($r === 'inspector' && ($c['inspector_id'] ?? '') === $u['id']);
  }
  return false;
}
/** who may UPDATE the existing row $old, and which columns they may change. Returns the allowed column list or null for "not allowed". */
function mayUpdate(string $t, array $u, array $old): ?array {
  $r = $u['role'];
  switch ($t) {
    case 'clients': return $r === 'admin' ? ['name'] : null;
    case 'posts': return is_($u, 'admin', 'entry') ? array_diff(array_keys(SPEC['posts']), ['id', 'created_at']) : null;
    case 'guards': return is_($u, 'admin', 'entry') ? array_diff(array_keys(SPEC['guards']), ['id', 'created_at']) : null;
    case 'guard_pay': return is_($u, 'admin', 'entry') ? ['salary', 'currency'] : null;
    case 'incidents':
      if ($r === 'admin') return array_diff(array_keys(SPEC['incidents']), ['id', 'by_user']);
      return $r === 'supervisor' && canSee($u, $old['post_id']) ? ['status'] : null;       // a supervisor can close or reopen, never rewrite
    case 'notes': return $r === 'admin' ? ['kind', 'text', 'vis', 'guard_id'] : null;
    case 'missions':
      if ($r === 'admin') return array_diff(array_keys(SPEC['missions']), ['id']);
      return $r === 'inspector' && $old['inspector_id'] === $u['id'] ? ['status', 'done_ts'] : null;
    case 'audits': case 'verifications': return $r === 'admin' ? array_diff(array_keys(SPEC[$t]), ['id']) : null;
  }
  return null;
}
function stampTs(array $u, array &$c): void { if ($u['role'] !== 'admin' || empty($c['ts'])) $c['ts'] = nowMs(); }

function insertRow(string $t, array $u, array $raw, ?int $at = null): string {
  $c = clean($t, $raw, true);
  if ($t === 'guard_pay') throw new Deny('Use upsert');
  $id = $c['id'] ?? uuid(); $c['id'] = $id;
  if (!mayInsert($t, $u, $c)) throw new Deny('Not allowed', 403);
  if (in_array($t, ['clients', 'posts', 'guards'], true)) $c['created_at'] = nowMs();
  switch ($t) {
    case 'inspections': case 'incidents': case 'notes': stampTs($u, $c); $c['by_user'] = $u['id']; if ($t === 'inspections') $c['has_photo'] = isset($c['photo']) ? 1 : 0; break;
    case 'audits': case 'verifications': case 'missions': stampTs($u, $c); break;
    case 'checkins': judge($u, $c, $at); break;
  }
  if ($t === 'posts' && !empty($c['supervisor_id'])) { $s = exists('profiles', 'id', $c['supervisor_id']); if (!$s || $s['role'] !== 'supervisor') throw new Deny('Choose a supervisor account'); }
  if ($t === 'missions' || $t === 'audits' || $t === 'verifications') { $i = exists('profiles', 'id', $c['inspector_id']); if (!$i || $i['role'] !== 'inspector') throw new Deny('Choose an inspector account'); }
  if (!isset($c['ts']) && array_key_exists('ts', SPEC[$t])) $c['ts'] = nowMs();
  $keys = array_keys($c);
  x("INSERT INTO $t(" . implode(',', $keys) . ') VALUES (' . implode(',', array_fill(0, count($keys), '?')) . ')', array_values($c));
  return $id;
}
/** The server decides who checked in, when, how far from the post, and whether it counts as on time. */
function judge(array $u, array &$c, ?int $at = null): void {
  $r = $u['role'];
  $c['by_user'] = $u['id'];
  if ($at !== null) $c['ts'] = $at; elseif ($r !== 'admin' || empty($c['ts'])) $c['ts'] = nowMs();
  if ($r === 'guard') {
    if (!$u['guard_id']) throw new Deny('This account is not linked to a guard');
    $c['guard_id'] = $u['guard_id'];
    if (!isset($c['lat']) || !isset($c['lng'])) throw new Deny('Location is required');
    if (empty($c['photo'])) throw new Deny('A selfie is required');
    $sh = $c['shift'] ?? null; $t0 = (int) $c['ts'];
    $dup = $sh === null ? q('SELECT 1 FROM checkins WHERE guard_id = ? AND shift IS NULL AND ts > ? AND ts < ?', [$c['guard_id'], $t0 - 4 * 3600000, $t0 + 4 * 3600000]) : q('SELECT 1 FROM checkins WHERE guard_id = ? AND shift = ? AND ts > ? AND ts < ?', [$c['guard_id'], $sh, $t0 - 4 * 3600000, $t0 + 4 * 3600000]);
    if ($dup) throw new Deny('Already checked in for this shift');
    closeStaleShifts($c['guard_id']);
    x('UPDATE checkins SET end_ts = ?, end_auto = 1 WHERE guard_id = ? AND end_ts IS NULL AND ts > ? AND ts < ?', [$t0, $c['guard_id'], $t0 - 3 * 86400000, $t0]);   // a new start closes any shift the guard forgot to end
    $c['late'] = ($at !== null && nowMs() - $at > 300000) ? 1 : 0;       // saved on the phone without signal and sent later
  }
  $p = exists('posts', 'id', $c['post_id']);
  if ($p && $p['lat'] !== null && isset($c['lat'], $c['lng'])) { $d = distM((float) $c['lat'], (float) $c['lng'], (float) $p['lat'], (float) $p['lng']); $c['dist'] = $d; $c['ok'] = ($d <= 150 && ($c['acc'] ?? 0) <= 200) ? 1 : 0; }
  else { $c['dist'] = null; $c['ok'] = 0; }
}
/** A shift nobody ended is closed at its scheduled end (an hour of grace) and marked automatic, so managers can tell it from a real end. */
function closeStaleShifts(?string $guardId = null): void {
  $now = nowMs(); $w = 'c.end_ts IS NULL AND c.ts < ? AND c.ts > ?'; $p = [$now - 3600000, $now - 3 * 86400000];
  if ($guardId !== null) { $w .= ' AND c.guard_id = ?'; $p[] = $guardId; }
  foreach (q("SELECT c.id, c.ts, c.shift, p.shifts FROM checkins c JOIN posts p ON p.id = c.post_id WHERE $w LIMIT 500", $p) as $r) {
    $len = 12; $sh = json_decode((string) $r['shifts'], true);
    if ($r['shift'] !== null && is_array($sh) && isset($sh[(int) $r['shift']]['s'], $sh[(int) $r['shift']]['e'])) { $d = (((int) $sh[(int) $r['shift']]['e'] - (int) $sh[(int) $r['shift']]['s']) % 24 + 24) % 24; if ($d > 0) $len = $d; }
    $end = (int) $r['ts'] + $len * 3600000;
    if ($end + 3600000 <= $now) x('UPDATE checkins SET end_ts = ?, end_auto = 1 WHERE id = ? AND end_ts IS NULL', [$end, $r['id']]);
  }
}
/** The guard ends the shift they started. The server finds it, measures the distance, and stamps the time. */
function endShift(array $u, array $b, ?int $at = null): array {
  if ($u['role'] !== 'guard' || !$u['guard_id']) throw new Deny('Only a guard can end a shift', 403);
  $lat = $b['lat'] ?? null; $lng = $b['lng'] ?? null; $acc = $b['acc'] ?? null;
  if (!is_numeric($lat) || !is_numeric($lng) || !is_finite((float) $lat) || !is_finite((float) $lng) || abs((float) $lat) > 90 || abs((float) $lng) > 180) throw new Deny('Location is required');
  if ($acc !== null && !is_numeric($acc)) throw new Deny('Bad acc');
  closeStaleShifts($u['guard_id']);
  $lim = $at ?? nowMs();
  $r = q('SELECT id, post_id, ts FROM checkins WHERE guard_id = ? AND end_ts IS NULL AND ts > ? AND ts <= ? ORDER BY ts DESC LIMIT 1', [$u['guard_id'], nowMs() - 3 * 86400000, $lim]);
  if (!$r && $at !== null) $r = q('SELECT id, post_id, ts FROM checkins WHERE guard_id = ? AND end_auto = 1 AND ts > ? AND ts <= ? ORDER BY ts DESC LIMIT 1', [$u['guard_id'], nowMs() - 3 * 86400000, $lim]);   // the server closed it while the phone had no signal; the real end replaces that guess
  if (!$r) throw new Deny('No open shift to end');
  if ($at !== null && $at <= (int) $r[0]['ts']) throw new Deny('The end is before the start');
  $p = exists('posts', 'id', $r[0]['post_id']);
  $d = $p && $p['lat'] !== null ? distM((float) $lat, (float) $lng, (float) $p['lat'], (float) $p['lng']) : null;
  $ok = $d !== null && $d <= 150 && ($acc === null || (float) $acc <= 200) ? 1 : 0;
  $t = $at ?? nowMs(); $late = ($at !== null && nowMs() - $at > 300000) ? 1 : 0;
  x('UPDATE checkins SET end_ts = ?, end_lat = ?, end_lng = ?, end_dist = ?, end_ok = ?, end_auto = 0, end_late = ? WHERE id = ? AND (end_ts IS NULL OR end_auto = 1)', [$t, (float) $lat, (float) $lng, $d, $ok, $late, $r[0]['id']]);
  return ['id' => $r[0]['id'], 'end_ts' => $t, 'end_dist' => $d === null ? null : (int) round($d), 'end_ok' => (bool) $ok];
}
/** A guard with no signal saves the start or end on the phone with the phone's clock; this turns that into server time. A wrong phone clock is corrected by how far it was off when it finally reached us. */
function lateAt(array $b): int {
  $at = $b['at'] ?? null; $sent = $b['sent'] ?? null;
  if (!is_numeric($at) || !is_numeric($sent)) throw new Deny('Bad time');
  $now = nowMs(); $skew = $now - (int) $sent;
  if (abs($skew) > 30 * 86400000) throw new Deny('The phone clock is wrong');
  $t = (int) $at + (abs($skew) > 120000 ? $skew : 0);
  if ($t < $now - 3 * 86400000) throw new Deny('The saved time is too old');
  return min($t, $now);
}
function updateRow(string $t, array $u, array $raw, string $key = 'id'): void {
  $id = $raw[$key] ?? null; if (!isId($id)) throw new Deny('Bad id'); $id = strtolower($id);
  $old = exists($t, $key, $id); if (!$old) throw new Deny('Not found', 404);
  $allow = mayUpdate($t, $u, $old); if ($allow === null) throw new Deny('Not allowed', 403);
  $c = clean($t, $raw, false);
  $set = array_intersect_key($c, array_flip($allow));
  unset($set[$key]);
  if ($t === 'inspections' || $t === 'incidents') unset($set['by_user']);
  if (isset($set['ts']) && $u['role'] !== 'admin') unset($set['ts']);
  if ($t === 'posts' && !empty($set['supervisor_id'])) { $s = exists('profiles', 'id', $set['supervisor_id']); if (!$s || $s['role'] !== 'supervisor') throw new Deny('Choose a supervisor account'); }
  if (!$set) return;
  x("UPDATE $t SET " . implode(',', array_map(fn($k) => "$k = ?", array_keys($set))) . " WHERE $key = ?", array_merge(array_values($set), [$id]));
}
function payRow(array $u, array $raw): void {
  if (!is_($u, 'admin', 'entry')) throw new Deny('Not allowed', 403);
  $c = clean('guard_pay', $raw, true);
  if (!exists('guards', 'id', $c['guard_id'])) throw new Deny('Not found', 404);
  $old = exists('guard_pay', 'guard_id', $c['guard_id']);
  if ($old) x('UPDATE guard_pay SET salary = ?, currency = ? WHERE guard_id = ?', [$c['salary'] ?? null, $c['currency'], $c['guard_id']]);
  else x('INSERT INTO guard_pay(guard_id,salary,currency) VALUES (?,?,?)', [$c['guard_id'], $c['salary'] ?? null, $c['currency']]);
  logAct($u['id'], $old ? 'salary_update' : 'salary_insert', $c['guard_id'], ['old' => $old ? $old['salary'] : null, 'new' => $c['salary'] ?? null, 'currency' => $c['currency']]);
}
function writeRow(string $t, string $op, array $u, array $row): void {
  if (!isset(SPEC[$t])) throw new Deny('Unknown table');
  if ($t === 'guard_pay') { payRow($u, $row); return; }
  if ($op === 'insert') { insertRow($t, $u, $row); return; }
  if ($op === 'update') { updateRow($t, $u, $row); return; }
  if ($op === 'upsert') { $id = $row['id'] ?? null; if (isId($id) && exists($t, 'id', strtolower($id))) updateRow($t, $u, $row); else insertRow($t, $u, $row); return; }
  throw new Deny('Unknown operation');
}
