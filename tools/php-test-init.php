<?php
// Test helper: builds a throwaway SQLite database from the MySQL schema and fills it with test people. Usage: php php-test-init.php <folder>
$dir = $argv[1]; @mkdir($dir, 0777, true); $f = "$dir/test.sqlite"; @unlink($f);
file_put_contents("$dir/config.php", "<?php return ['driver'=>'sqlite','path'=>" . var_export($f, true) . ",'setup_token'=>'test-setup-token-0123456789'];");
$pdo = new PDO("sqlite:$f"); $pdo->exec('PRAGMA foreign_keys=ON'); $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
$sql = file_get_contents(__DIR__ . '/../php/schema.mysql.sql');
$sql = preg_replace('/\) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;/', ');', $sql);
$pdo->exec($sql);
if (($argv[2] ?? '') === 'empty') { echo '{}'; exit; }
$H = password_hash('Test-Password-123', PASSWORD_DEFAULT); $n = (int) (microtime(true) * 1000);
$U = ['admin' => 'a1', 'sup' => 'a2', 'sup2' => 'a3', 'g1' => 'a4', 'g2' => 'a5', 'cl' => 'a6', 'insp' => 'a7', 'entry' => 'a8', 'insp2' => 'a9', 'thr' => 'b1', 'idn' => 'b2', 'idg' => 'b3'];
$id = fn($p, $k) => sprintf('%s0000000-0000-4000-8000-0000000000%s', $p, substr('0' . $k, -2));
$C1 = $id('2', '01'); $P1 = $id('1', '01'); $P2 = $id('1', '02'); $G1 = $id('3', '01'); $G2 = $id('3', '02');
$ins = fn($t, $r) => $pdo->prepare("INSERT INTO $t(" . implode(',', array_keys($r)) . ') VALUES (' . implode(',', array_fill(0, count($r), '?')) . ')')->execute(array_values($r));
$ins('clients', ['id' => $C1, 'name' => 'Client A', 'created_at' => $n]);
$roles = ['admin' => 'admin', 'sup' => 'supervisor', 'sup2' => 'supervisor', 'g1' => 'guard', 'g2' => 'guard', 'cl' => 'client', 'insp' => 'inspector', 'entry' => 'entry', 'insp2' => 'inspector', 'thr' => 'supervisor', 'idn' => 'supervisor', 'idg' => 'guard'];
$uid = []; $i = 0; foreach ($roles as $k => $r) { $i++; $uid[$k] = $id('4', (string) $i); }
foreach ($roles as $k => $r) $ins('profiles', ['id' => $uid[$k], 'name' => ucfirst($k), 'email' => "$k@x.com", 'pass_hash' => $H, 'role' => $r, 'created_at' => $n, 'client_id' => $k === 'cl' ? $C1 : null]);
$ins('posts', ['id' => $P1, 'code' => 'DAM-001', 'name' => 'Post 1', 'client_id' => $C1, 'lat' => 33.5138, 'lng' => 36.2765, 'shifts' => '[]', 'supervisor_id' => $uid['sup'], 'created_at' => $n]);
$ins('posts', ['id' => $P2, 'code' => 'DAM-002', 'name' => 'Post 2', 'lat' => 33.6, 'lng' => 36.3, 'shifts' => '[]', 'supervisor_id' => $uid['sup2'], 'created_at' => $n]);
foreach ([[$G1, 'Guard One', '0944', 'Mum', '0933'], [$G2, 'Guard Two', '0955', 'Dad', '0966']] as [$g, $nm, $ph, $en, $ep])
  $ins('guards', ['id' => $g, 'name' => $nm, 'phone' => $ph, 'post_id' => $P1, 'shift' => 0, 'trained' => 0, 'licensed' => 0, 'status' => 'active', 'em_name' => $en, 'em_phone' => $ep, 'created_at' => $n]);
$pdo->exec("UPDATE profiles SET guard_id = '$G1' WHERE id = '{$uid['g1']}'"); $pdo->exec("UPDATE profiles SET guard_id = '$G2' WHERE id = '{$uid['g2']}'"); $pdo->exec("UPDATE profiles SET guard_id = '$G2' WHERE id = '{$uid['idg']}'");
$ins('guard_pay', ['guard_id' => $G1, 'salary' => 350, 'currency' => 'USD']);
$ins('inspections', ['id' => $id('5', '01'), 'post_id' => $P1, 'ts' => $n, 'score' => 88, 'note' => 'inspection note', 'has_photo' => 0]);
$ins('incidents', ['id' => $id('6', '01'), 'post_id' => $P1, 'ts' => $n, 'type' => 'theft', 'sev' => 'low', 'text' => 'Original text', 'status' => 'open']);
echo json_encode(['u' => $uid, 'P1' => $P1, 'P2' => $P2, 'C1' => $C1, 'G1' => $G1, 'G2' => $G2, 'file' => $f]);
