CREATE TABLE result_revisions (
 id uuid PRIMARY KEY,exam_id uuid NOT NULL,version integer NOT NULL,digest text NOT NULL,data jsonb NOT NULL,
 published_at timestamptz,release_at timestamptz,UNIQUE(exam_id,version)
);
CREATE TABLE candidate_results (
 revision_id uuid NOT NULL REFERENCES result_revisions(id),candidate_id uuid NOT NULL,data jsonb NOT NULL,
 PRIMARY KEY(revision_id,candidate_id)
);
CREATE INDEX candidate_results_owner ON candidate_results(candidate_id,revision_id);
CREATE INDEX result_revisions_exam_release ON result_revisions(exam_id,version DESC,release_at) WHERE release_at IS NOT NULL;
