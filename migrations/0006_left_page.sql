-- Record when a student leaves the quiz page.
ALTER TABLE attempts ADD COLUMN away_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE attempts ADD COLUMN away_seconds INTEGER NOT NULL DEFAULT 0;
