CREATE TABLE application_photos (
 application_id uuid PRIMARY KEY REFERENCES applications(id), version integer NOT NULL DEFAULT 1 CHECK(version=1),
 content_type text NOT NULL CHECK(content_type IN ('image/png','image/jpeg')), digest text NOT NULL, bytes bytea,
 object_key text NOT NULL, state text NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','running','ready','failed')),
 attempts integer NOT NULL DEFAULT 0, available_at timestamptz NOT NULL DEFAULT now(), lease_token uuid, lease_until timestamptz, trace_id uuid NOT NULL
);
CREATE TRIGGER photo_roster_guard BEFORE INSERT OR UPDATE ON application_photos FOR EACH ROW EXECUTE FUNCTION protect_sealed_roster();
