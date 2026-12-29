-- Optional and deliberately separate from preview migrations and workspace backups.
CREATE SCHEMA IF NOT EXISTS zhiyu_private;
CREATE TABLE IF NOT EXISTS zhiyu_private.dashboard_layouts (
  workspace text PRIMARY KEY,
  hidden jsonb NOT NULL CHECK (jsonb_typeof(hidden) = 'array'),
  revision integer NOT NULL CHECK (revision > 0)
);
-- Existing installations retain their hidden modules and use the default order until edited.
ALTER TABLE zhiyu_private.dashboard_layouts
  ADD COLUMN IF NOT EXISTS panel_order jsonb CHECK (jsonb_typeof(panel_order) = 'array');
REVOKE ALL ON zhiyu_private.dashboard_layouts FROM PUBLIC;
