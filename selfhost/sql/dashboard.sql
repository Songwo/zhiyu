-- Optional and deliberately separate from preview migrations and workspace backups.
CREATE SCHEMA IF NOT EXISTS zhiyu_private;
CREATE TABLE IF NOT EXISTS zhiyu_private.dashboard_layouts (
  workspace text PRIMARY KEY,
  hidden jsonb NOT NULL CHECK (jsonb_typeof(hidden) = 'array'),
  revision integer NOT NULL CHECK (revision > 0)
);
REVOKE ALL ON zhiyu_private.dashboard_layouts FROM PUBLIC;
