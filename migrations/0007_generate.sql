-- Count AI question generations, to share the free daily allowance fairly.
CREATE TABLE IF NOT EXISTS ai_uses (who TEXT NOT NULL, used_at INTEGER NOT NULL);
