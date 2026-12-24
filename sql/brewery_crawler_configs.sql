-- Stores the discovered crawler configs for each brewery.
-- Covers both event crawlers and beer release crawlers via config_type.
-- One row per (brewery_id, config_type); upsert to update.

CREATE TABLE IF NOT EXISTS brewery_crawler_configs (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  brewery_id       uuid        NOT NULL REFERENCES breweries(id) ON DELETE CASCADE,
  config_type      text        NOT NULL DEFAULT 'events',  -- 'events' | 'releases'
  config           jsonb       NOT NULL,
  source_type      text        NOT NULL,       -- redundant with config->>'type', useful for filtering
  enabled          boolean     NOT NULL DEFAULT true,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  last_synced_at   timestamptz,
  last_sync_result jsonb       -- { eventsAdded/releasesAdded, skipped, error? }
);

-- One events config and one releases config per brewery
CREATE UNIQUE INDEX IF NOT EXISTS brewery_crawler_configs_brewery_config_type_key
  ON brewery_crawler_configs (brewery_id, config_type);

-- Service role only — no public access
ALTER TABLE brewery_crawler_configs ENABLE ROW LEVEL SECURITY;
