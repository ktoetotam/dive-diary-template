-- One link per shared dive. Revoking deletes the row; sharing again makes a new token.
CREATE TABLE shares (
  token TEXT PRIMARY KEY,
  dive_id INTEGER NOT NULL UNIQUE REFERENCES dives(id) ON DELETE CASCADE,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
-- r2_key is always the untouched original (what people download);
-- display_key is a lighter copy for the page.
ALTER TABLE media ADD COLUMN display_key TEXT;
ALTER TABLE media ADD COLUMN filename TEXT;
