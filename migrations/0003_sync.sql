-- 2.13: two-way sync with a local organisation server.
-- tomb: remembers deletions so they reach the other side. conf: keeps the losing copy when both sides changed the same record.
CREATE TABLE IF NOT EXISTS tomb (
  tn   TEXT NOT NULL,
  path TEXT NOT NULL,
  upd  INTEGER NOT NULL,
  PRIMARY KEY (tn, path)
);
CREATE INDEX IF NOT EXISTS tomb_tn_upd ON tomb(tn, upd);
CREATE INDEX IF NOT EXISTS docs_tn_upd ON docs(tn, upd);
CREATE TABLE IF NOT EXISTS conf (
  id    INTEGER PRIMARY KEY AUTOINCREMENT,
  tn    TEXT NOT NULL,
  path  TEXT NOT NULL,
  at    INTEGER NOT NULL,
  loser TEXT NOT NULL,         -- 'local' or 'cloud': the side whose copy was replaced
  data  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS conf_tn ON conf(tn, at);
