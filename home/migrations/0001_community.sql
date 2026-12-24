-- The community at hotmix.studio: accounts (passkeys only), published
-- instruments (immutable versions, each with at most one parent), reports.

CREATE TABLE accounts (
  id INTEGER PRIMARY KEY,
  handle TEXT NOT NULL UNIQUE,
  user_handle TEXT NOT NULL UNIQUE,     -- the WebAuthn user id, base64url
  created INTEGER NOT NULL
);

CREATE TABLE credentials (
  id TEXT PRIMARY KEY,                  -- credential id, base64url
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  jwk TEXT NOT NULL,                    -- the public key, as a JWK
  alg INTEGER NOT NULL,                 -- COSE: -7 ES256, -257 RS256
  sign_count INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL
);
CREATE INDEX credentials_account ON credentials(account_id);

-- One-time WebAuthn challenges, five minutes each
CREATE TABLE challenges (
  id TEXT PRIMARY KEY,
  challenge TEXT NOT NULL,
  kind TEXT NOT NULL,                   -- 'register' or 'login'
  handle TEXT,
  user_handle TEXT,
  expires INTEGER NOT NULL
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,          -- SHA-256 of the cookie, hex
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  expires INTEGER NOT NULL
);

-- A published instrument: its id is a hash of its text, so it can't change.
-- parent is another version's id, a starter's slug, or null.
CREATE TABLE versions (
  id TEXT PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  parent TEXT,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  text TEXT NOT NULL,
  created INTEGER NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX versions_parent ON versions(parent);
CREATE INDEX versions_created ON versions(created);

CREATE TABLE reports (
  id INTEGER PRIMARY KEY,
  version_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  created INTEGER NOT NULL,
  resolved INTEGER NOT NULL DEFAULT 0
);
