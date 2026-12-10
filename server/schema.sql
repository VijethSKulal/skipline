CREATE TABLE IF NOT EXISTS users (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  business      TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS queues (
  id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  owner_id        BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name            TEXT NOT NULL,
  code            TEXT NOT NULL UNIQUE,
  is_open         BOOLEAN NOT NULL DEFAULT true,
  default_minutes INTEGER NOT NULL DEFAULT 10 CHECK (default_minutes BETWEEN 1 AND 240),
  last_number     INTEGER NOT NULL DEFAULT 0,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tokens (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  queue_id    BIGINT NOT NULL REFERENCES queues(id) ON DELETE CASCADE,
  number      INTEGER NOT NULL,
  name        TEXT NOT NULL,
  secret      TEXT NOT NULL UNIQUE,
  status      TEXT NOT NULL DEFAULT 'waiting'
              CHECK (status IN ('waiting', 'serving', 'done', 'skipped', 'removed', 'left')),
  joined_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  called_at   TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  UNIQUE (queue_id, number)
);

CREATE INDEX IF NOT EXISTS tokens_queue_status ON tokens (queue_id, status, number);

-- The database itself refuses to have two people being served in one queue.
CREATE UNIQUE INDEX IF NOT EXISTS one_serving_per_queue ON tokens (queue_id) WHERE status = 'serving';
