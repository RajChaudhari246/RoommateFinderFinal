-- =====================================================================
-- Migration 002: Express Session Persistence Table (connect-pg-simple)
-- Target: Supabase PostgreSQL 15+
-- =====================================================================

CREATE TABLE IF NOT EXISTS sessions (
  sid VARCHAR NOT NULL COLLATE "default",
  sess JSON NOT NULL,
  expire TIMESTAMP(6) NOT NULL,
  CONSTRAINT sessions_pkey PRIMARY KEY (sid) NOT DEFERRABLE INITIALLY IMMEDIATE
);

CREATE INDEX IF NOT EXISTS "IDX_sessions_expire" ON sessions (expire);
