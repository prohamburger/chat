-- Accounts, devices, rooms per account, friends and invites (phase 2).
-- Messages stay in the per-room Durable Objects. Everything that would reveal
-- room keys or message content is sealed in the browser before it gets here.

CREATE TABLE users (
  id          TEXT PRIMARY KEY,          -- random, also the chat uid ("u_" + id)
  google_sub  TEXT NOT NULL UNIQUE,
  email       TEXT NOT NULL,             -- lower case
  name        TEXT NOT NULL,
  avatar      TEXT,                      -- small JPEG data URL
  avatar_v    INTEGER NOT NULL DEFAULT 0,
  pub         TEXT,                      -- identity public key (ECDH P-256, raw, base64)
  vault       TEXT,                      -- identity private key sealed with the account key
  recovery    TEXT,                      -- account key sealed with a key derived from the recovery code
  created_at  INTEGER NOT NULL
);
CREATE INDEX users_email ON users(email);

CREATE TABLE sessions (
  id          TEXT PRIMARY KEY,          -- SHA-256 of the bearer token
  user_id     TEXT NOT NULL,
  device      TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL,
  last_seen   INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);

CREATE TABLE rooms (
  topic       TEXT PRIMARY KEY,          -- same id the Durable Object uses
  owner_id    TEXT,
  kind        TEXT NOT NULL DEFAULT 'group',  -- group | dm
  dm_key      TEXT UNIQUE,               -- "<id>:<id>" for direct chats
  created_at  INTEGER NOT NULL
);

CREATE TABLE memberships (
  user_id     TEXT NOT NULL,
  topic       TEXT NOT NULL,
  sealed      TEXT NOT NULL,             -- {r, k, name} sealed with the account key
  state       TEXT NOT NULL DEFAULT 'active',  -- active | removed
  updated_at  INTEGER NOT NULL,
  PRIMARY KEY (user_id, topic)
);
CREATE INDEX memberships_topic ON memberships(topic);

CREATE TABLE friends (
  a           TEXT NOT NULL,             -- a < b
  b           TEXT NOT NULL,
  status      TEXT NOT NULL,             -- pending | accepted
  requested_by TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  PRIMARY KEY (a, b)
);
CREATE INDEX friends_b ON friends(b);

CREATE TABLE invites (
  id          TEXT PRIMARY KEY,
  to_user     TEXT NOT NULL,
  from_user   TEXT NOT NULL,
  kind        TEXT NOT NULL,             -- room | move
  topic       TEXT NOT NULL,             -- the room the invite is for (move: the old room)
  sealed      TEXT NOT NULL,             -- {r, k, name} sealed for the recipient (ECDH)
  created_at  INTEGER NOT NULL
);
CREATE INDEX invites_to ON invites(to_user);

-- Adding a device: the new device posts a public key, another device of the
-- same account seals the account key to it.
CREATE TABLE links (
  code        TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL,
  pub         TEXT NOT NULL,
  reply       TEXT,
  created_at  INTEGER NOT NULL
);
CREATE INDEX links_user ON links(user_id);
