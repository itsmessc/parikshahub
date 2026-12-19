CREATE TABLE simulation_cases (
 case_id uuid PRIMARY KEY, payment_id uuid NOT NULL UNIQUE,
 mode text NOT NULL CHECK(mode IN ('normal','timeout-duplicate-late','pending','conflict')),
 virtual_seconds integer NOT NULL DEFAULT 0 CHECK(virtual_seconds>=0)
);
CREATE TABLE charges (
 payment_id uuid PRIMARY KEY, gateway_transaction_id uuid NOT NULL UNIQUE,
 amount_paise integer NOT NULL CHECK(amount_paise=50000), currency text NOT NULL CHECK(currency='INR'),
 case_id uuid NOT NULL REFERENCES simulation_cases(case_id), debit_applied boolean NOT NULL,
 charge_requests integer NOT NULL DEFAULT 1, status_queries integer NOT NULL DEFAULT 0,
 response_timeouts integer NOT NULL DEFAULT 0
);
CREATE TABLE callbacks (
 id uuid PRIMARY KEY, case_id uuid NOT NULL REFERENCES simulation_cases(case_id),
 body jsonb NOT NULL, due_seconds integer NOT NULL, attempts integer NOT NULL DEFAULT 0,
 lease_until timestamptz, retry_at timestamptz NOT NULL DEFAULT now(), delivered_at timestamptz
);
CREATE INDEX callbacks_due ON callbacks(retry_at) WHERE delivered_at IS NULL;
