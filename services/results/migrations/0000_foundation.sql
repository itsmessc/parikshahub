CREATE TABLE outbox (
 event_id uuid PRIMARY KEY, body jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 published_at timestamptz, available_at timestamptz NOT NULL DEFAULT now(),
 attempts integer NOT NULL DEFAULT 0, lease_token uuid, lease_until timestamptz
);
CREATE INDEX outbox_pending ON outbox (available_at, created_at) WHERE published_at IS NULL;
CREATE TABLE inbox (consumer text NOT NULL, event_id uuid NOT NULL, processed_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (consumer,event_id));
CREATE TABLE event_history (event_id uuid PRIMARY KEY, body jsonb NOT NULL, recorded_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE foundation_receipts (probe_id uuid PRIMARY KEY, event_id uuid NOT NULL UNIQUE, effect_count integer NOT NULL CHECK (effect_count > 0));
