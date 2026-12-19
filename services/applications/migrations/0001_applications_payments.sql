ALTER TABLE users ADD COLUMN fee_waiver_eligible boolean NOT NULL DEFAULT false;
CREATE TABLE exams (
 id uuid PRIMARY KEY, name text NOT NULL, application_deadline timestamptz NOT NULL,
 fee_paise integer NOT NULL CHECK (fee_paise = 50000), currency text NOT NULL CHECK (currency = 'INR')
);
CREATE TABLE applications (
 id uuid PRIMARY KEY, candidate_id uuid NOT NULL REFERENCES users(id), exam_id uuid NOT NULL REFERENCES exams(id),
 full_name text NOT NULL, date_of_birth date NOT NULL, district_preferences jsonb NOT NULL,
 ground_floor boolean NOT NULL, scribe boolean NOT NULL, request_digest text NOT NULL,
 fee_paise integer NOT NULL CHECK (fee_paise IN (0,50000)), waiver_policy_version integer NOT NULL DEFAULT 1,
 eligible boolean NOT NULL, version integer NOT NULL DEFAULT 1, applied_at timestamptz NOT NULL,
 UNIQUE(candidate_id,exam_id)
);
CREATE TABLE payment_intents (
 id uuid PRIMARY KEY, application_id uuid NOT NULL UNIQUE REFERENCES applications(id),
 status text NOT NULL CHECK(status IN ('pending','confirmed','reconciliation_required')),
 amount_paise integer NOT NULL CHECK(amount_paise=50000), currency text NOT NULL CHECK(currency='INR'),
 gateway_transaction_id uuid UNIQUE, reconciliation_required boolean NOT NULL DEFAULT false,
 trace_id uuid NOT NULL, created_at timestamptz NOT NULL, confirmed_at timestamptz
);
CREATE TABLE payment_observations (
 observation_id uuid PRIMARY KEY, payment_id uuid NOT NULL REFERENCES payment_intents(id),
 source text NOT NULL CHECK(source IN ('callback','query','charge')), body jsonb NOT NULL,
 digest text NOT NULL, received_at timestamptz NOT NULL
);
CREATE TABLE fee_ledger (
 payment_id uuid PRIMARY KEY REFERENCES payment_intents(id), application_id uuid NOT NULL UNIQUE REFERENCES applications(id),
 amount_paise integer NOT NULL CHECK(amount_paise=50000), currency text NOT NULL CHECK(currency='INR'),
 gateway_transaction_id uuid NOT NULL UNIQUE, recorded_at timestamptz NOT NULL
);
CREATE TABLE idempotency_requests (
 candidate_id uuid NOT NULL REFERENCES users(id), idempotency_key text NOT NULL,
 request_digest text NOT NULL, payment_id uuid NOT NULL REFERENCES payment_intents(id),
 PRIMARY KEY(candidate_id,idempotency_key)
);
CREATE TABLE payment_work (
 payment_id uuid PRIMARY KEY REFERENCES payment_intents(id), available_at timestamptz NOT NULL DEFAULT now(),
 lease_token uuid, lease_until timestamptz, attempts integer NOT NULL DEFAULT 0,
 last_error text, completed_at timestamptz
);
CREATE INDEX payment_work_due ON payment_work(available_at) WHERE completed_at IS NULL;
