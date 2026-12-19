CREATE TABLE received_rosters(id uuid PRIMARY KEY,exam_id uuid NOT NULL,expected_count integer,page_count integer,digest text,sealed boolean NOT NULL DEFAULT false);
CREATE TABLE received_roster_pages(roster_id uuid NOT NULL REFERENCES received_rosters(id),page_index integer NOT NULL,digest text NOT NULL,member_count integer NOT NULL CHECK(member_count BETWEEN 1 AND 1000),PRIMARY KEY(roster_id,page_index));
CREATE TABLE roster_members(roster_id uuid NOT NULL REFERENCES received_rosters(id),application_id uuid NOT NULL,candidate_id uuid NOT NULL,applied_at timestamptz NOT NULL,preferences integer[] NOT NULL,ground_floor boolean NOT NULL,scribe boolean NOT NULL,PRIMARY KEY(roster_id,application_id),UNIQUE(roster_id,candidate_id));
ALTER TABLE allocation_runs ADD COLUMN roster_id uuid REFERENCES received_rosters(id),ADD COLUMN request_key uuid,ADD COLUMN expected_count integer,ADD COLUMN snapshot_cursor uuid,ADD COLUMN stage_cursor uuid,ADD COLUMN copied_count integer NOT NULL DEFAULT 0,ADD COLUMN staged_count integer NOT NULL DEFAULT 0,ADD COLUMN phase text NOT NULL DEFAULT 'queued';
ALTER TABLE allocation_runs DROP CONSTRAINT allocation_runs_exam_id_projection_version_capacity_version_key;
CREATE UNIQUE INDEX allocation_legacy_identity ON allocation_runs(exam_id,projection_version,capacity_version) WHERE roster_id IS NULL;
CREATE UNIQUE INDEX allocation_bulk_request ON allocation_runs(exam_id,request_key) WHERE request_key IS NOT NULL;
ALTER TABLE run_applicants ADD COLUMN applied_at timestamptz;
CREATE INDEX applicant_projection_exam ON applicant_projection(exam_id);
