CREATE TABLE scoring_cohorts (exam_id uuid PRIMARY KEY,id uuid NOT NULL UNIQUE,members jsonb NOT NULL);
CREATE TABLE scoring_runs (
 id uuid PRIMARY KEY,exam_id uuid NOT NULL REFERENCES scoring_cohorts(exam_id),version integer NOT NULL,
 body jsonb NOT NULL,UNIQUE(exam_id,version)
);
