CREATE TABLE exam_state (
 exam_id uuid PRIMARY KEY, projection_version integer NOT NULL DEFAULT 0,
 capacity_version integer NOT NULL DEFAULT 0, pools jsonb NOT NULL DEFAULT '[]', active_run_id uuid
);
CREATE TABLE applicant_projection (
 application_id uuid PRIMARY KEY, exam_id uuid NOT NULL REFERENCES exam_state(exam_id), candidate_id uuid NOT NULL,
 submitted jsonb, eligibility_version integer NOT NULL DEFAULT 0, eligible boolean NOT NULL DEFAULT false,
 UNIQUE(exam_id,candidate_id)
);
CREATE TABLE allocation_runs (
 id uuid PRIMARY KEY, exam_id uuid NOT NULL REFERENCES exam_state(exam_id), projection_version integer NOT NULL,
 capacity_version integer NOT NULL, policy_version text NOT NULL DEFAULT 'deterministic-matching-v1', status text NOT NULL CHECK(status IN ('queued','running','complete','infeasible','stale','failed')),
 applicants jsonb NOT NULL, pools jsonb NOT NULL, trace_id uuid NOT NULL,
 input_digest text, assignment_digest text, failure jsonb, lease_token uuid, lease_until timestamptz, failure_attempts integer NOT NULL DEFAULT 0,
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(exam_id,projection_version,capacity_version)
);
ALTER TABLE exam_state ADD FOREIGN KEY(active_run_id) REFERENCES allocation_runs(id);
CREATE TABLE run_applicants (
 run_id uuid NOT NULL REFERENCES allocation_runs(id), application_id uuid NOT NULL, candidate_id uuid NOT NULL,
 preferences integer[] NOT NULL, ground_floor boolean NOT NULL, scribe boolean NOT NULL,
 PRIMARY KEY(run_id,application_id), UNIQUE(run_id,candidate_id)
);
CREATE TABLE run_pools (
 run_id uuid NOT NULL REFERENCES allocation_runs(id), pool_id text NOT NULL,
 centre_id text NOT NULL, session_id text NOT NULL, district integer NOT NULL,
 capacity integer NOT NULL CHECK(capacity BETWEEN 0 AND 1200), ground_floor boolean NOT NULL, scribe boolean NOT NULL,
 PRIMARY KEY(run_id,pool_id)
);
CREATE TABLE seat_assignments (
 run_id uuid NOT NULL, application_id uuid NOT NULL, pool_id text NOT NULL, seat_number integer NOT NULL CHECK(seat_number>0),
 PRIMARY KEY(run_id,application_id), UNIQUE(run_id,pool_id,seat_number),
 FOREIGN KEY(run_id,application_id) REFERENCES run_applicants(run_id,application_id),
 FOREIGN KEY(run_id,pool_id) REFERENCES run_pools(run_id,pool_id)
);
CREATE FUNCTION check_seat_assignment() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p run_pools; a run_applicants;
BEGIN
 SELECT * INTO STRICT p FROM run_pools WHERE run_id=NEW.run_id AND pool_id=NEW.pool_id;
 SELECT * INTO STRICT a FROM run_applicants WHERE run_id=NEW.run_id AND application_id=NEW.application_id;
 IF NEW.seat_number>p.capacity OR NOT (p.district=ANY(a.preferences))
    OR (a.ground_floor AND NOT p.ground_floor) OR (a.scribe AND NOT p.scribe) THEN
   RAISE EXCEPTION 'incompatible or over-capacity seat' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER seat_assignment_compatible BEFORE INSERT OR UPDATE ON seat_assignments FOR EACH ROW EXECUTE FUNCTION check_seat_assignment();
