CREATE TABLE upload_sessions (
 id uuid PRIMARY KEY, hub_id uuid NOT NULL, idempotency_key uuid NOT NULL, manifest jsonb NOT NULL,
 status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','accepted','duplicate','conflict')),
 sheet_id uuid, UNIQUE(hub_id,idempotency_key)
);
CREATE TABLE upload_parts (
 upload_id uuid NOT NULL REFERENCES upload_sessions(id), part_number integer NOT NULL CHECK(part_number BETWEEN 0 AND 31),
 digest text NOT NULL, size integer NOT NULL CHECK(size BETWEEN 1 AND 131072), object_key text NOT NULL,
 PRIMARY KEY(upload_id,part_number)
);
CREATE TABLE sheet_objects (digest text PRIMARY KEY, object_key text NOT NULL, size integer NOT NULL);
CREATE TABLE sheet_versions (
 id uuid PRIMARY KEY, exam_id uuid NOT NULL, candidate_id uuid NOT NULL, session_id text NOT NULL, revision integer NOT NULL,
 digest text NOT NULL REFERENCES sheet_objects(digest), answers jsonb NOT NULL,
 UNIQUE(exam_id,candidate_id,session_id,revision)
);
CREATE INDEX sheet_versions_by_exam ON sheet_versions(exam_id,session_id,candidate_id);
