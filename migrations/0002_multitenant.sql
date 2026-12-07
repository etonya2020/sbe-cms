-- 2.0: one deployment, many organisations ("tenants"). Every document belongs to a tenant.

CREATE TABLE IF NOT EXISTS tenants (
  slug       TEXT PRIMARY KEY,          -- the short name in the address: /c/<slug>/
  name       TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'active',   -- active | suspended
  host       TEXT UNIQUE,               -- optional own address, e.g. attendance.client.co.ke
  setup_salt TEXT,                      -- hash of the one-time setup key given to the client
  setup_hash TEXT,
  brand      TEXT,                      -- JSON: {"accent":"#0B2A5B","gold":"#B8860B"}
  max_staff  INTEGER,                   -- NULL = no limit
  expires    INTEGER,                   -- epoch ms; NULL = never
  note       TEXT,
  created    INTEGER NOT NULL,
  updated    INTEGER NOT NULL
);

-- Move any 1.x data into a tenant called "main", so an existing deployment keeps working.
ALTER TABLE docs RENAME TO docs_v1;
ALTER TABLE revs RENAME TO revs_v1;
DROP INDEX IF EXISTS docs_col;

CREATE TABLE docs (
  tn   TEXT NOT NULL,
  path TEXT NOT NULL,
  col  TEXT NOT NULL,
  id   TEXT NOT NULL,
  data TEXT NOT NULL,
  ver  INTEGER NOT NULL DEFAULT 1,
  upd  INTEGER NOT NULL,
  PRIMARY KEY (tn, path)
);
CREATE INDEX docs_tn_col ON docs(tn, col);

CREATE TABLE revs (
  tn  TEXT NOT NULL,
  col TEXT NOT NULL,
  n   INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (tn, col)
);

INSERT INTO docs(tn,path,col,id,data,ver,upd) SELECT 'main',path,col,id,data,ver,upd FROM docs_v1;
INSERT INTO revs(tn,col,n) SELECT 'main',col,n FROM revs_v1;
INSERT INTO tenants(slug,name,status,created,updated)
  SELECT 'main','Main organisation','active',CAST(strftime('%s','now') AS INTEGER)*1000,CAST(strftime('%s','now') AS INTEGER)*1000
  WHERE EXISTS (SELECT 1 FROM docs_v1);
DROP TABLE docs_v1;
DROP TABLE revs_v1;
