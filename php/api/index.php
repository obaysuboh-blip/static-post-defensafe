<?php
// Post Command API. One door for the whole app: POST /api/?a=<action> with a JSON body.
declare(strict_types=1);
require __DIR__ . '/lib.php';

header('Cache-Control: no-store'); header('X-Content-Type-Options: nosniff');
if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') fail(405, 'POST only');
// Only our own pages may call this: custom header (browsers block it cross-site) and a matching Origin.
if (($_SERVER['HTTP_X_GP'] ?? '') !== '1') fail(403, 'Not allowed');
$org = $_SERVER['HTTP_ORIGIN'] ?? '';
if ($org !== '' && parse_url($org, PHP_URL_HOST) !== preg_replace('/:\d+$/', '', (string) ($_SERVER['HTTP_HOST'] ?? ''))) fail(403, 'Not allowed');

$a = (string) ($_GET['a'] ?? '');
$b = body();
try {
  switch ($a) {
    case 'login':
      login((string) ($b['email'] ?? ''), (string) ($b['password'] ?? ''));
      out(['ok' => true]);
    case 'logout': endSession(); out(['ok' => true]);
    case 'session': needMe(); out(['ok' => true]);

    case 'load': {
      $u = needMe();
      $t = [];
      closeStaleShifts();
      foreach (['posts', 'guards', 'inspections', 'checkins', 'incidents', 'clients', 'notes', 'missions', 'audits', 'verifications'] as $n) $t[$n] = readTable($n, $u);
      $t['profiles'] = readProfiles($u);
      $t['guard_pay'] = readTable('guard_pay', $u);
      $me = $u; unset($me['guard_post']); $me['owner'] = ownerId() === $u['id'];
      out(['me' => $me, 't' => $t]);
    }

    case 'sync': {
      $u = needMe();
      $t = (string) ($b['table'] ?? ''); $row = $b['row'] ?? null;
      if (!is_array($row)) fail(400, 'Bad request');
      db()->beginTransaction(); writeRow($t, (string) ($b['op'] ?? ''), $u, $row); db()->commit();
      out(['ok' => true]);
    }
    case 'syncMany': {
      $u = needMe();
      $t = (string) ($b['table'] ?? ''); $rows = $b['rows'] ?? null;
      if (!is_array($rows) || count($rows) > 1000) fail(400, 'Bad request');
      db()->beginTransaction();
      foreach ($rows as $row) { if (!is_array($row)) throw new Deny('Bad request'); writeRow($t, $t === 'guard_pay' ? 'upsert' : 'insert', $u, $row); }
      db()->commit();
      out(['ok' => true, 'n' => count($rows)]);
    }

    case 'shiftEnd': {
      $u = needMe();
      $at = isset($b['at']) ? lateAt($b) : null;
      db()->beginTransaction(); $res = endShift($u, $b, $at); db()->commit();
      out(['ok' => true] + $res);
    }
    case 'checkinLate': {      // a start that was saved on the phone while it had no signal
      $u = needMe(); if ($u['role'] !== 'guard') fail(403, 'Not allowed');
      $row = $b['row'] ?? null; if (!is_array($row)) fail(400, 'Bad request');
      if (isset($row['id']) && isId($row['id']) && ($ex = exists('checkins', 'id', strtolower($row['id'])))) { if ($ex['by_user'] !== $u['id']) fail(403, 'Not allowed'); out(['ok' => true, 'dup' => true]); }   // sent twice: already there
      $at = lateAt($b);
      db()->beginTransaction(); insertRow('checkins', $u, $row, $at); db()->commit();
      out(['ok' => true]);
    }
    case 'checkinPhotos': {
      $u = needMe(); $gid = $b['guardId'] ?? '';
      if (!isId($gid)) out(['rows' => []]);
      [$s, $p] = scope($u, 'post_id');
      $w = "guard_id = ? AND $s"; $p = array_merge([strtolower($gid)], $p);
      if ($u['role'] === 'guard') { $w .= ' AND by_user = ?'; $p[] = $u['id']; }
      $rows = q("SELECT id, ts, dist, ok, photo, end_ts, end_ok, end_auto, late, end_late FROM checkins WHERE $w ORDER BY ts DESC LIMIT 5", $p);
      out(['rows' => array_map(fn($r) => ['id' => $r['id'], 'ts' => (int) $r['ts'], 'dist' => $r['dist'] === null ? null : (float) $r['dist'], 'ok' => (bool) $r['ok'], 'photo' => $r['photo'], 'endTs' => $r['end_ts'] === null ? null : (int) $r['end_ts'], 'endOk' => $r['end_ts'] === null ? null : (bool) $r['end_ok'], 'endAuto' => (bool) $r['end_auto'], 'late' => (bool) $r['late'], 'endLate' => (bool) $r['end_late']], $rows)]);
    }
    case 'photo': {      // one inspection photo, only to people who may read inspections
      $u = needMe(); $id = $b['id'] ?? '';
      if (($b['table'] ?? '') !== 'inspections' || !isId($id) || !is_($u, 'admin', 'supervisor', 'client')) out(['photo' => null]);
      [$s, $p] = scope($u, 'post_id');
      $r = q("SELECT photo FROM inspections WHERE id = ? AND $s", array_merge([strtolower($id)], $p));
      out(['photo' => $r ? $r[0]['photo'] : null]);
    }

    // ---- account management: management only; giving, changing and removing roles is the super admin's alone ----
    case 'userCreate': case 'userRole': case 'userPassword': case 'userDelete': {
      $u = needMe(); if ($u['role'] !== 'admin') fail(403, 'Not allowed');
      $own = ownerId(); if ($a !== 'userPassword' && $u['id'] !== $own) fail(403, 'Only the Chief Digital Officer can do this');
      if ($a === 'userCreate') {
        $email = strtolower(trim((string) ($b['email'] ?? ''))); $name = trim((string) ($b['name'] ?? '')); $role = $b['role'] ?? '';
        if (!preg_match('/^[^@\s]{1,64}@[^@\s]{1,120}\.[^@\s]{2,}$/', $email) || $name === '' || mb_strlen($name) > 120 || !in_array($role, ['admin', 'supervisor', 'client', 'guard', 'inspector', 'entry'], true)) fail(400, 'Check the name, email and role');
        $bad = pwProblem($b['password'] ?? null, $email); if ($bad) fail(400, $bad);
        foreach (['client_id', 'guard_id'] as $k) if (!empty($b[$k]) && !isId($b[$k])) fail(400, 'Invalid link');
        if (q('SELECT 1 FROM profiles WHERE email = ?', [$email])) fail(400, 'This email already has an account');
        $id = uuid();
        x('INSERT INTO profiles(id,name,email,pass_hash,phone,gov,role,alias,client_id,guard_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)', [
          $id, $name, $email, password_hash((string) $b['password'], PASSWORD_DEFAULT), substr((string) ($b['phone'] ?? ''), 0, 30) ?: null, substr((string) ($b['gov'] ?? ''), 0, 20) ?: null, $role,
          $role === 'inspector' ? (substr((string) ($b['alias'] ?? ''), 0, 60) ?: null) : null, $role === 'client' && !empty($b['client_id']) ? strtolower($b['client_id']) : null, $role === 'guard' && !empty($b['guard_id']) ? strtolower($b['guard_id']) : null, nowMs()]);
        logAct($u['id'], 'user_create', $id, ['role' => $role, 'email' => $email]);
        out(['id' => $id]);
      }
      $id = $b['id'] ?? ''; if (!isId($id)) fail(400, 'Invalid account'); $id = strtolower($id);
      if ($a === 'userRole') {
        $role = $b['role'] ?? '';
        if (!in_array($role, ['admin', 'supervisor', 'client', 'guard', 'inspector', 'entry'], true)) fail(400, 'Choose a role');
        if ($id === $own) fail(400, 'The Chief Digital Officer account cannot be changed');
        $t = q('SELECT role FROM profiles WHERE id = ?', [$id]); if (!$t) fail(404, 'Not found');
        $link = function (string $key, string $table, string $msg) use ($b): string { $v = $b[$key] ?? ''; if (!isId($v) || !exists($table, 'id', strtolower($v))) fail(400, $msg); return strtolower($v); };
        $guard = $role === 'guard' ? $link('guard_id', 'guards', 'Choose the guard record') : null;
        $client = $role === 'client' ? $link('client_id', 'clients', 'Choose the client company') : null;
        if ($guard && q('SELECT 1 FROM profiles WHERE guard_id = ? AND id <> ?', [$guard, $id])) fail(400, 'This guard record already has an account');
        $alias = $role === 'inspector' ? (mb_substr(trim((string) ($b['alias'] ?? '')), 0, 60) ?: null) : null;
        $gov = substr((string) ($b['gov'] ?? ''), 0, 20) ?: null;
        db()->beginTransaction();
        x('UPDATE profiles SET role = ?, guard_id = ?, client_id = ?, alias = ?, gov = ? WHERE id = ?', [$role, $guard, $client, $alias, $gov, $id]);
        if ($role !== 'supervisor') x('UPDATE posts SET supervisor_id = NULL WHERE supervisor_id = ?', [$id]);
        if ($t[0]['role'] !== $role) x('DELETE FROM sessions WHERE user_id = ?', [$id]);   // they sign in again and get the new screens
        db()->commit();
        logAct($u['id'], 'role_change', $id, ['from' => $t[0]['role'], 'to' => $role]);
        out(['ok' => true]);
      }
      if ($a === 'userPassword') {
        if ($id === $own && $u['id'] !== $own) fail(403, 'Only the Chief Digital Officer can do this');
        $bad = pwProblem($b['password'] ?? null, ''); if ($bad) fail(400, $bad);
        $t = q('SELECT email FROM profiles WHERE id = ?', [$id]); if (!$t) fail(404, 'Not found');
        $bad = pwProblem($b['password'], $t[0]['email']); if ($bad) fail(400, $bad);
        x('UPDATE profiles SET pass_hash = ? WHERE id = ?', [password_hash((string) $b['password'], PASSWORD_DEFAULT), $id]);
        x('DELETE FROM sessions WHERE user_id = ?', [$id]);
        logAct($u['id'], 'password_reset', $id);
        out(['ok' => true]);
      }
      if ($id === $u['id']) fail(400, 'You cannot remove yourself');
      $t = q('SELECT role FROM profiles WHERE id = ?', [$id]); if (!$t) fail(404, 'Not found');
      if ($t[0]['role'] === 'admin' && (int) q("SELECT COUNT(*) c FROM profiles WHERE role = 'admin'")[0]['c'] < 2) fail(400, 'There must always be one admin');
      db()->beginTransaction();
      x('DELETE FROM sessions WHERE user_id = ?', [$id]);
      x('DELETE FROM profiles WHERE id = ?', [$id]);
      db()->commit();
      logAct($u['id'], 'user_delete', $id);
      out(['ok' => true]);
    }
    default: fail(404, 'Unknown request');
  }
} catch (Deny $e) {
  if (db()->inTransaction()) db()->rollBack();
  fail($e->httpCode, $e->getMessage());
} catch (Throwable $e) {
  if (db()->inTransaction()) db()->rollBack();
  error_log('GP: ' . $e->getMessage());
  fail(400, 'Could not save. Check the data and try again.');
}
