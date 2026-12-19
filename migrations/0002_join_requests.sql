-- Invite links that need the owner's approval. The link holds only a join id,
-- never the room key: the owner seals the key for the requester's one-time
-- public key when approving. Approved guests (no account) stay listed here so
-- the owner can move them to a new key, or leave them out (kick).

CREATE TABLE join_links (
  id          TEXT PRIMARY KEY,
  topic       TEXT NOT NULL UNIQUE,
  created_at  INTEGER NOT NULL
);

CREATE TABLE join_reqs (
  id          TEXT PRIMARY KEY,
  topic       TEXT NOT NULL,             -- room the request is for (follows moves)
  name        TEXT NOT NULL,
  uid         TEXT NOT NULL,             -- the requester's chat uid
  user_id     TEXT,                      -- set when signed in
  pub         TEXT NOT NULL,             -- requester's one-time ECDH public key
  secret      TEXT NOT NULL,             -- SHA-256 of the requester's polling secret
  status      TEXT NOT NULL,             -- pending | approved | rejected | removed
  reply       TEXT,                      -- room {r, k, name} sealed for pub
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);
CREATE INDEX join_reqs_topic ON join_reqs(topic, status);
