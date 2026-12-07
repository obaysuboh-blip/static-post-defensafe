-- Post Command database for MySQL 5.7+ / MariaDB 10.3+. Run ONCE in phpMyAdmin (Import tab, or paste into the SQL tab)
-- on the empty database. Times are stored as milliseconds since 1970 (UTC). Ids are UUID text made by the server.

CREATE TABLE IF NOT EXISTS clients (
  id CHAR(36) NOT NULL PRIMARY KEY,
  name VARCHAR(190) NOT NULL,
  created_at BIGINT NOT NULL,
  UNIQUE (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS profiles (
  id CHAR(36) NOT NULL PRIMARY KEY,
  name VARCHAR(200) NOT NULL,
  email VARCHAR(190) NOT NULL,
  pass_hash VARCHAR(255) NOT NULL,
  phone VARCHAR(40),
  gov VARCHAR(40),
  role VARCHAR(12) NOT NULL,
  alias VARCHAR(60),
  client_id CHAR(36),
  guard_id CHAR(36),
  created_at BIGINT NOT NULL,
  UNIQUE (email),
  FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS posts (
  id CHAR(36) NOT NULL PRIMARY KEY,
  code VARCHAR(64) NOT NULL,
  name VARCHAR(190) NOT NULL,
  client_id CHAR(36),
  gov VARCHAR(40),
  lat DOUBLE,
  lng DOUBLE,
  shifts LONGTEXT NOT NULL,
  supervisor_id CHAR(36),
  contract_end VARCHAR(10),
  note TEXT,
  created_at BIGINT NOT NULL,
  UNIQUE (code),
  FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE SET NULL,
  FOREIGN KEY (supervisor_id) REFERENCES profiles(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS guards (
  id CHAR(36) NOT NULL PRIMARY KEY,
  name VARCHAR(200) NOT NULL,
  phone VARCHAR(40),
  post_id CHAR(36) NOT NULL,
  shift INT NOT NULL,
  trained TINYINT NOT NULL,
  licensed TINYINT NOT NULL,
  photo LONGTEXT,
  phone2 VARCHAR(40),
  area VARCHAR(120),
  start_date VARCHAR(10),
  status VARCHAR(12) NOT NULL,
  trained_on VARCHAR(10),
  licensed_on VARCHAR(10),
  skills VARCHAR(500),
  em_name VARCHAR(200),
  em_rel VARCHAR(60),
  em_phone VARCHAR(40),
  created_at BIGINT NOT NULL,
  FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS inspections (
  id CHAR(36) NOT NULL PRIMARY KEY,
  post_id CHAR(36) NOT NULL,
  ts BIGINT NOT NULL,
  items LONGTEXT,
  score INT NOT NULL,
  note TEXT,
  photo LONGTEXT,
  has_photo TINYINT NOT NULL,
  by_user CHAR(36),
  FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
  FOREIGN KEY (by_user) REFERENCES profiles(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS checkins (
  id CHAR(36) NOT NULL PRIMARY KEY,
  post_id CHAR(36) NOT NULL,
  guard_id CHAR(36),
  shift INT,
  ts BIGINT NOT NULL,
  lat DOUBLE,
  lng DOUBLE,
  acc DOUBLE,
  dist DOUBLE,
  ok TINYINT NOT NULL,
  photo LONGTEXT,
  by_user CHAR(36),
  end_ts BIGINT,
  end_lat DOUBLE,
  end_lng DOUBLE,
  end_dist DOUBLE,
  end_ok TINYINT,
  end_auto TINYINT,
  late TINYINT,
  end_late TINYINT,
  FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
  FOREIGN KEY (guard_id) REFERENCES guards(id) ON DELETE SET NULL,
  FOREIGN KEY (by_user) REFERENCES profiles(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS incidents (
  id CHAR(36) NOT NULL PRIMARY KEY,
  post_id CHAR(36) NOT NULL,
  ts BIGINT NOT NULL,
  type VARCHAR(60) NOT NULL,
  sev VARCHAR(6) NOT NULL,
  text TEXT NOT NULL,
  status VARCHAR(8) NOT NULL,
  by_user CHAR(36),
  FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
  FOREIGN KEY (by_user) REFERENCES profiles(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS notes (
  id CHAR(36) NOT NULL PRIMARY KEY,
  post_id CHAR(36) NOT NULL,
  guard_id CHAR(36),
  ts BIGINT NOT NULL,
  kind VARCHAR(12) NOT NULL,
  text TEXT NOT NULL,
  vis VARCHAR(6) NOT NULL,
  by_user CHAR(36),
  FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
  FOREIGN KEY (guard_id) REFERENCES guards(id) ON DELETE SET NULL,
  FOREIGN KEY (by_user) REFERENCES profiles(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS missions (
  id CHAR(36) NOT NULL PRIMARY KEY,
  post_id CHAR(36) NOT NULL,
  inspector_id CHAR(36) NOT NULL,
  reason VARCHAR(12) NOT NULL,
  note TEXT,
  status VARCHAR(6) NOT NULL,
  due VARCHAR(10),
  ts BIGINT NOT NULL,
  done_ts BIGINT,
  FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
  FOREIGN KEY (inspector_id) REFERENCES profiles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS audits (
  id CHAR(36) NOT NULL PRIMARY KEY,
  post_id CHAR(36) NOT NULL,
  mission_id CHAR(36),
  inspector_id CHAR(36) NOT NULL,
  ts BIGINT NOT NULL,
  items LONGTEXT,
  score INT NOT NULL,
  fairness VARCHAR(6) NOT NULL,
  verdict VARCHAR(10),
  headcount INT,
  note TEXT,
  photo LONGTEXT,
  FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
  FOREIGN KEY (mission_id) REFERENCES missions(id) ON DELETE SET NULL,
  FOREIGN KEY (inspector_id) REFERENCES profiles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS verifications (
  id CHAR(36) NOT NULL PRIMARY KEY,
  kind VARCHAR(20) NOT NULL,
  ref_id CHAR(36),
  post_id CHAR(36) NOT NULL,
  inspector_id CHAR(36) NOT NULL,
  ts BIGINT NOT NULL,
  verdict VARCHAR(10) NOT NULL,
  note TEXT,
  photo LONGTEXT,
  FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
  FOREIGN KEY (inspector_id) REFERENCES profiles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS guard_pay (
  guard_id CHAR(36) NOT NULL PRIMARY KEY,
  salary DOUBLE,
  currency VARCHAR(6) NOT NULL,
  FOREIGN KEY (guard_id) REFERENCES guards(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS audit_log (
  id CHAR(36) NOT NULL PRIMARY KEY,
  ts BIGINT NOT NULL,
  actor CHAR(36),
  action VARCHAR(40) NOT NULL,
  target VARCHAR(80),
  detail TEXT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS sessions (
  token_hash CHAR(64) NOT NULL PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  created_at BIGINT NOT NULL,
  last_seen BIGINT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS login_attempts (
  k VARCHAR(190) NOT NULL,
  ts BIGINT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE INDEX posts_sup ON posts(supervisor_id);
CREATE INDEX posts_client ON posts(client_id);
CREATE INDEX guards_post ON guards(post_id);
CREATE INDEX insp_post ON inspections(post_id, ts);
CREATE INDEX chk_post ON checkins(post_id, ts);
CREATE INDEX chk_guard ON checkins(guard_id, ts);
CREATE INDEX chk_ts ON checkins(ts);
CREATE INDEX inc_post ON incidents(post_id, ts);
CREATE INDEX notes_post ON notes(post_id, ts);
CREATE INDEX miss_insp ON missions(inspector_id, status);
CREATE INDEX audit_post ON audits(post_id, ts);
CREATE INDEX log_ts ON audit_log(ts);
CREATE INDEX att_k ON login_attempts(k, ts);
CREATE INDEX sess_user ON sessions(user_id);
