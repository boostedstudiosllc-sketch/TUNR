import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

// Append only. Entry N takes the database from version N to N + 1. Times are epoch milliseconds.
const MIGRATIONS = [
  `
  CREATE TABLE users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    handle TEXT UNIQUE,
    name TEXT NOT NULL DEFAULT '',
    max_loudness TEXT NOT NULL DEFAULT 'kerfuffle',
    quiet_start TEXT,
    quiet_end TEXT,
    timezone TEXT NOT NULL DEFAULT 'UTC',
    allow_guests INTEGER NOT NULL DEFAULT 1,
    guests_may_use_paid INTEGER NOT NULL DEFAULT 0,
    paused INTEGER NOT NULL DEFAULT 0,
    source TEXT,
    created_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE login_tokens (
    hash TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    ref TEXT,
    expires_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE sessions (
    hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX sessions_user ON sessions(user_id);

  CREATE TABLE channels (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    target TEXT NOT NULL,
    label TEXT NOT NULL,
    position INTEGER NOT NULL,
    verified_at INTEGER,
    code_hash TEXT,
    code_expires_at INTEGER,
    code_tries INTEGER NOT NULL DEFAULT 0,
    problem TEXT,
    UNIQUE (user_id, type, target)
  ) STRICT;

  -- What someone agreed to when they added a phone number. Outlives the channel, not the account.
  CREATE TABLE phone_consents (
    id INTEGER PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    number TEXT NOT NULL,
    wording TEXT NOT NULL,
    agreed_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX phone_consents_user ON phone_consents(user_id);

  CREATE TABLE messages (
    id TEXT PRIMARY KEY,
    receiver_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    sender_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    ip_key TEXT NOT NULL,
    from_name TEXT NOT NULL,
    body TEXT NOT NULL,
    loudness TEXT NOT NULL,
    status_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    acked_at INTEGER,
    reply TEXT
  ) STRICT;
  CREATE INDEX messages_receiver ON messages(receiver_id, created_at);
  CREATE INDEX messages_sender ON messages(sender_id);

  -- One row per link sent, so a retry never breaks the link in an earlier copy.
  CREATE TABLE ack_links (
    hash TEXT PRIMARY KEY,
    message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE
  ) STRICT;
  CREATE INDEX ack_links_message ON ack_links(message_id);

  CREATE TABLE deliveries (
    id INTEGER PRIMARY KEY,
    message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    channel_id TEXT REFERENCES channels(id) ON DELETE SET NULL,
    type TEXT NOT NULL,
    round INTEGER NOT NULL,
    state TEXT NOT NULL DEFAULT 'waiting'
      CHECK (state IN ('waiting', 'sending', 'sent', 'failed', 'cancelled')),
    due_at INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    changed_at INTEGER NOT NULL, -- last change of state; on 'sent' rows, when it was sent (docs/PROCESS.md)
    reason TEXT
  ) STRICT;
  CREATE INDEX deliveries_due ON deliveries(state, due_at);
  CREATE INDEX deliveries_message ON deliveries(message_id);
  CREATE INDEX deliveries_channel ON deliveries(channel_id);

  CREATE TABLE blocks (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    sender_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    ip_key TEXT NOT NULL,
    from_name TEXT NOT NULL,
    created_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX blocks_user ON blocks(user_id);
  CREATE INDEX blocks_sender ON blocks(sender_id);

  CREATE TABLE hits (key TEXT NOT NULL, at INTEGER NOT NULL) STRICT;
  CREATE INDEX hits_key ON hits(key, at);

  CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
  INSERT INTO meta VALUES ('salt', lower(hex(randomblob(32))));
  `,
  `
  -- Phone numbers whose holder replied STOP, as keyed hashes. Belongs to no account, and is never purged.
  CREATE TABLE do_not_contact (key TEXT PRIMARY KEY, at INTEGER NOT NULL) STRICT;
  `,
]

export function openDb(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(path)
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000')

  const statements = new Map()
  const prepare = (sql) => {
    if (!statements.has(sql)) statements.set(sql, db.prepare(sql))
    return statements.get(sql)
  }
  const api = {
    get: (sql, ...args) => prepare(sql).get(...args),
    all: (sql, ...args) => prepare(sql).all(...args),
    run: (sql, ...args) => prepare(sql).run(...args),
    /** Runs a synchronous function as one all-or-nothing transaction. */
    tx(fn) {
      db.exec('BEGIN IMMEDIATE')
      try {
        const result = fn()
        db.exec('COMMIT')
        return result
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    },
    close: () => db.close(),
  }

  api.tx(() => {
    const { user_version: version } = db.prepare('PRAGMA user_version').get()
    if (version > MIGRATIONS.length) throw new Error('This database was made by a newer version of this server.')
    for (const sql of MIGRATIONS.slice(version)) db.exec(sql)
    db.exec(`PRAGMA user_version = ${MIGRATIONS.length}`)
  })
  return api
}
