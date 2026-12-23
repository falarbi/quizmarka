CREATE TABLE IF NOT EXISTS quizzes (
  id TEXT PRIMARY KEY,
  admin_key TEXT NOT NULL,
  title TEXT NOT NULL,
  minutes INTEGER NOT NULL,
  shuffle INTEGER NOT NULL DEFAULT 0,
  show_score INTEGER NOT NULL DEFAULT 0,
  closed INTEGER NOT NULL DEFAULT 0,
  data TEXT NOT NULL,          -- questions with answers (never sent to students)
  created_at INTEGER NOT NULL,
  owner TEXT,                  -- email of the signed-in lecturer, if any
  roster TEXT,                 -- optional class list, {INDEX: name}
  geo TEXT                     -- optional location check, {lat, lng, radius}
);

CREATE TABLE IF NOT EXISTS attempts (
  id TEXT PRIMARY KEY,
  quiz_id TEXT NOT NULL,
  name TEXT NOT NULL,
  idx TEXT NOT NULL,           -- index number
  started_at INTEGER NOT NULL,
  submitted_at INTEGER,
  answers TEXT,
  score INTEGER,
  total INTEGER,
  late INTEGER NOT NULL DEFAULT 0,
  overrides TEXT,              -- marks the lecturer set by hand
  away_count INTEGER NOT NULL DEFAULT 0,    -- times the student left the quiz page
  away_seconds INTEGER NOT NULL DEFAULT 0,
  UNIQUE (quiz_id, idx)        -- one attempt per index number
);

CREATE INDEX IF NOT EXISTS attempts_quiz ON attempts (quiz_id);

CREATE INDEX IF NOT EXISTS quizzes_owner ON quizzes (owner);
CREATE TABLE IF NOT EXISTS login_codes (email TEXT PRIMARY KEY, code_hash TEXT NOT NULL, expires_at INTEGER NOT NULL, guesses INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS code_sends (email TEXT NOT NULL, address TEXT NOT NULL, sent_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, email TEXT NOT NULL, expires_at INTEGER NOT NULL);
