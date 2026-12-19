CREATE INDEX applications_exam_roster ON applications(exam_id,id) WHERE eligible;
CREATE TABLE demo_roster_jobs(exam_id uuid PRIMARY KEY REFERENCES exams(id),total integer NOT NULL CHECK(total BETWEEN 1 AND 900000),seed integer NOT NULL,cursor integer NOT NULL DEFAULT 0,status text NOT NULL DEFAULT 'queued',trace_id uuid NOT NULL);
CREATE TABLE roster_seals(id uuid PRIMARY KEY,exam_id uuid NOT NULL UNIQUE REFERENCES exams(id),status text NOT NULL DEFAULT 'building',expected_count integer NOT NULL,cursor uuid,page_count integer NOT NULL DEFAULT 0,published_count integer NOT NULL DEFAULT 0,digest text,trace_id uuid NOT NULL);
CREATE TABLE roster_pages(roster_id uuid NOT NULL REFERENCES roster_seals(id),page_index integer NOT NULL,members jsonb NOT NULL,digest text NOT NULL,PRIMARY KEY(roster_id,page_index));
CREATE FUNCTION protect_sealed_roster() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE exam uuid;
BEGIN
 IF TG_TABLE_NAME='applications' THEN exam:=NEW.exam_id; ELSE SELECT exam_id INTO exam FROM applications WHERE id=NEW.application_id; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(exam::text,0));
 IF EXISTS(SELECT 1 FROM roster_seals WHERE exam_id=exam) THEN
  RAISE EXCEPTION 'exam roster closed' USING ERRCODE='23514',CONSTRAINT='exam_roster_closed';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER applications_roster_guard BEFORE INSERT OR UPDATE ON applications FOR EACH ROW EXECUTE FUNCTION protect_sealed_roster();
CREATE TRIGGER payment_roster_guard BEFORE INSERT ON payment_intents FOR EACH ROW EXECUTE FUNCTION protect_sealed_roster();
