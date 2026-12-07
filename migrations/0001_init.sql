-- Enterprise Attendance & Resource Management Information System: document store on Cloudflare D1.
CREATE TABLE IF NOT EXISTS docs (
  path TEXT PRIMARY KEY,           -- "collection/id"
  col  TEXT NOT NULL,
  id   TEXT NOT NULL,
  data TEXT NOT NULL,              -- JSON
  ver  INTEGER NOT NULL DEFAULT 1,
  upd  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS docs_col ON docs(col);

CREATE TABLE IF NOT EXISTS revs (     -- bumped on every write; clients poll this
  col TEXT PRIMARY KEY,
  n   INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);   -- session signing secret
CREATE TABLE IF NOT EXISTS throttle (                                    -- sign-in rate limit
  k TEXT PRIMARY KEY,
  n INTEGER NOT NULL,
  until INTEGER NOT NULL DEFAULT 0
);
