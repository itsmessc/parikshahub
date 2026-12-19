CREATE TABLE document_settings(exam_id uuid PRIMARY KEY REFERENCES exam_state(exam_id),version integer NOT NULL DEFAULT 1,body jsonb NOT NULL);
CREATE TABLE card_runs (
 id uuid PRIMARY KEY,exam_id uuid NOT NULL REFERENCES exam_state(exam_id),allocation_run_id uuid NOT NULL UNIQUE REFERENCES allocation_runs(id),roster_id uuid NOT NULL REFERENCES received_rosters(id),
 template_version text NOT NULL DEFAULT 'admit-card-v1',settings_version integer NOT NULL,settings jsonb NOT NULL,expected_count integer NOT NULL CHECK(expected_count>0),
 profile_count integer NOT NULL DEFAULT 0,ready_count integer NOT NULL DEFAULT 0,profile_cursor uuid,profiles_complete boolean NOT NULL DEFAULT false,
 status text NOT NULL DEFAULT 'preparing' CHECK(status IN ('preparing','generating','validating','ready','blocked','failed')),failure text,
 lease_token uuid,lease_until timestamptz,available_at timestamptz NOT NULL DEFAULT now(),attempts integer NOT NULL DEFAULT 0,
 manifest_digest text,ready_announced boolean NOT NULL DEFAULT false,trace_id uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE card_batches(id uuid PRIMARY KEY,run_id uuid NOT NULL REFERENCES card_runs(id),first_application_id uuid NOT NULL,last_application_id uuid NOT NULL,status text NOT NULL DEFAULT 'queued',UNIQUE(run_id,first_application_id));
CREATE TABLE card_profiles(run_id uuid NOT NULL REFERENCES card_runs(id),application_id uuid NOT NULL,candidate_id uuid NOT NULL,body jsonb NOT NULL,digest text NOT NULL,PRIMARY KEY(run_id,application_id),UNIQUE(run_id,candidate_id));
CREATE TABLE card_jobs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),run_id uuid NOT NULL REFERENCES card_runs(id),application_id uuid NOT NULL,candidate_id uuid NOT NULL,batch_id uuid NOT NULL REFERENCES card_batches(id),
 credential_id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,photo_version integer NOT NULL DEFAULT 1 CHECK(photo_version=1),template_version text NOT NULL DEFAULT 'admit-card-v1',
 status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','ready','failed')),attempts integer NOT NULL DEFAULT 0,
 lease_token uuid,lease_until timestamptz,object_key text,digest text,size integer,issued_at timestamptz,revoked_at timestamptz,revocation_reason text,
 UNIQUE(run_id,application_id),UNIQUE(run_id,candidate_id),FOREIGN KEY(run_id,application_id) REFERENCES card_profiles(run_id,application_id)
);
CREATE INDEX card_jobs_batch ON card_jobs(batch_id,application_id);
CREATE INDEX card_jobs_run_status ON card_jobs(run_id,status);
