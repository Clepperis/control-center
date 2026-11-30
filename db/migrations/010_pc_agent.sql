-- PC agent: the owner's computer connects out to Control Center and runs
-- bounded jobs (list/read/find/search/write/run). Writes and commands the AI
-- proposes wait in 'awaiting_approval' until the owner decides.
CREATE TABLE pc_sessions (
  id uuid PRIMARY KEY,
  owner_subject text NOT NULL,
  state text NOT NULL DEFAULT 'idle' CHECK(state IN ('idle','working','waiting','failed')),
  messages jsonb NOT NULL DEFAULT '[]'::jsonb,
  steps integer NOT NULL DEFAULT 0 CHECK(steps >= 0),
  error text CHECK(error IS NULL OR length(error) <= 500),
  lease_until timestamptz,
  lease_token uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pc_sessions_owner ON pc_sessions(owner_subject, updated_at DESC);
CREATE TABLE pc_jobs (
  id uuid PRIMARY KEY,
  owner_subject text NOT NULL,
  session_id uuid REFERENCES pc_sessions(id),
  tool_call_id text CHECK(tool_call_id IS NULL OR length(tool_call_id) <= 200),
  kind text NOT NULL CHECK(kind IN ('list','read','find','search','write','run')),
  input jsonb NOT NULL,
  state text NOT NULL CHECK(state IN ('awaiting_approval','queued','running','done','failed','rejected','expired')),
  result jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  claimed_at timestamptz,
  finished_at timestamptz,
  UNIQUE(session_id, tool_call_id)
);
CREATE INDEX pc_jobs_queue ON pc_jobs(state, created_at);
CREATE INDEX pc_jobs_owner ON pc_jobs(owner_subject, created_at DESC);
CREATE TABLE pc_agent_status (
  id smallint PRIMARY KEY CHECK(id = 1),
  hostname text NOT NULL CHECK(length(hostname) <= 200),
  platform text NOT NULL CHECK(length(platform) <= 50),
  home text NOT NULL CHECK(length(home) <= 500),
  version text NOT NULL CHECK(length(version) <= 50),
  last_seen timestamptz NOT NULL
);
