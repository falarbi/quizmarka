-- Lecturer sign-in.
ALTER TABLE quizzes ADD COLUMN owner TEXT;
CREATE INDEX IF NOT EXISTS quizzes_owner ON quizzes (owner);
CREATE TABLE IF NOT EXISTS login_codes (email TEXT PRIMARY KEY, code_hash TEXT NOT NULL, expires_at INTEGER NOT NULL, guesses INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS code_sends (email TEXT NOT NULL, address TEXT NOT NULL, sent_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, email TEXT NOT NULL, expires_at INTEGER NOT NULL);
