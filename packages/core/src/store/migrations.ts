/**
 * Ordered schema migrations. Step N (1-based) brings `PRAGMA user_version`
 * from N-1 to N. Append new steps; never edit an applied one.
 * All timestamps are epoch milliseconds (INTEGER).
 */
export const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE projects (
    id INTEGER PRIMARY KEY,
    main_path TEXT NOT NULL UNIQUE,
    slug TEXT NOT NULL UNIQUE,
    enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
    last_error TEXT
  );

  CREATE TABLE task_snapshots (
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    task_id TEXT NOT NULL,
    status TEXT NOT NULL,
    assignees TEXT NOT NULL DEFAULT '[]',
    title TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    raw TEXT NOT NULL,
    PRIMARY KEY (project_id, task_id)
  );

  CREATE TABLE runs (
    id INTEGER PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    task_id TEXT NOT NULL,
    run_number INTEGER NOT NULL,
    state TEXT NOT NULL,
    branch TEXT,
    worktree_path TEXT,
    base_sha TEXT,
    factory_version TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    outcome TEXT,
    UNIQUE (project_id, task_id, run_number)
  );
  CREATE INDEX runs_open ON runs(project_id, task_id) WHERE state NOT IN ('done', 'aborted');

  CREATE TABLE steps (
    id INTEGER PRIMARY KEY,
    run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
    ordinal INTEGER NOT NULL,
    role TEXT NOT NULL,
    state TEXT NOT NULL,
    started_at INTEGER,
    ended_at INTEGER,
    model TEXT,
    session_id TEXT,
    child_pid INTEGER,
    setting_sources TEXT,
    turns INTEGER,
    duration_ms INTEGER,
    duration_api_ms INTEGER,
    input_tokens INTEGER,
    output_tokens INTEGER,
    cache_read_tokens INTEGER,
    cache_create_tokens INTEGER,
    cost_usd REAL,
    exit_subtype TEXT,
    error TEXT,
    UNIQUE (run_id, ordinal)
  );

  CREATE TABLE review_findings (
    id INTEGER PRIMARY KEY,
    run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
    step_id INTEGER NOT NULL REFERENCES steps(id) ON DELETE CASCADE,
    severity TEXT NOT NULL CHECK (severity IN ('blocking', 'minor', 'nit')),
    file TEXT,
    line INTEGER,
    summary TEXT NOT NULL,
    scenario TEXT,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'fixed'))
  );
  CREATE INDEX review_findings_run ON review_findings(run_id, status);

  CREATE TABLE decisions (
    id INTEGER PRIMARY KEY,
    run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('approve', 'send_back', 'abort')),
    comment TEXT,
    at INTEGER NOT NULL
  );
  CREATE INDEX decisions_run ON decisions(run_id, at);

  CREATE TABLE events (
    id INTEGER PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    task_id TEXT,
    kind TEXT NOT NULL,
    payload TEXT NOT NULL DEFAULT '{}',
    at INTEGER NOT NULL,
    processed INTEGER NOT NULL DEFAULT 0 CHECK (processed IN (0, 1))
  );
  CREATE INDEX events_unprocessed ON events(id) WHERE processed = 0;

  CREATE TABLE held_writes (
    id INTEGER PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    ordinal INTEGER NOT NULL,
    payload TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    flushed_at INTEGER,
    UNIQUE (project_id, ordinal)
  );
  CREATE INDEX held_writes_pending ON held_writes(project_id, ordinal) WHERE flushed_at IS NULL;
  `,
  `
  CREATE TABLE project_warnings (
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    message TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (project_id, kind)
  );

  CREATE TABLE task_holds (
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    task_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    message TEXT NOT NULL,
    details TEXT NOT NULL DEFAULT '{}',
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (project_id, task_id)
  );
  `,
  `
  CREATE TABLE questions (
    id INTEGER PRIMARY KEY,
    run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
    step_id INTEGER NOT NULL REFERENCES steps(id) ON DELETE CASCADE,
    question TEXT NOT NULL,
    asked_at INTEGER NOT NULL,
    reply TEXT,
    replied_at INTEGER
  );
  CREATE INDEX questions_run ON questions(run_id, id);
  `,
  `
  ALTER TABLE steps ADD COLUMN output TEXT;

  CREATE TABLE evidence_results (
    id INTEGER PRIMARY KEY,
    run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('ac', 'dod', 'check')),
    number INTEGER,
    name TEXT,
    text TEXT NOT NULL,
    result TEXT NOT NULL CHECK (result IN ('pass', 'fail')),
    artifacts TEXT NOT NULL DEFAULT '[]',
    note TEXT NOT NULL DEFAULT '',
    ordinal INTEGER NOT NULL,
    UNIQUE (run_id, ordinal)
  );
  `,
  `
  ALTER TABLE steps ADD COLUMN round INTEGER NOT NULL DEFAULT 1;
  ALTER TABLE runs ADD COLUMN round INTEGER NOT NULL DEFAULT 1;
  `,
  `
  ALTER TABLE steps ADD COLUMN auth_source TEXT;
  `,
  `
  ALTER TABLE runs ADD COLUMN target_branch TEXT;
  `,
  `
  ALTER TABLE steps ADD COLUMN resume_id INTEGER;
  ALTER TABLE runs ADD COLUMN budget_extra_usd REAL NOT NULL DEFAULT 0;

  CREATE TABLE resumes (
    id INTEGER PRIMARY KEY,
    run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    round INTEGER NOT NULL,
    actor TEXT NOT NULL,
    turns INTEGER,
    minutes REAL,
    budget_usd REAL,
    last_step_id INTEGER NOT NULL,
    at INTEGER NOT NULL
  );
  CREATE INDEX resumes_run ON resumes(run_id, id);
  `,
  `
  ALTER TABLE runs ADD COLUMN feature_branch TEXT;
  `,
  `
  CREATE TABLE decisions_new (
    id INTEGER PRIMARY KEY,
    run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('approve', 'approve-plan', 'send_back', 'abort')),
    comment TEXT,
    at INTEGER NOT NULL
  );
  INSERT INTO decisions_new (id, run_id, kind, comment, at) SELECT id, run_id, kind, comment, at FROM decisions;
  DROP TABLE decisions;
  ALTER TABLE decisions_new RENAME TO decisions;
  CREATE INDEX decisions_run ON decisions(run_id, at);
  `,
  `
  CREATE TABLE statements (
    id INTEGER PRIMARY KEY,
    run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
    ref TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('should', 'verdict', 'problem', 'choice', 'note')),
    title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    about TEXT NOT NULL DEFAULT '[]',
    reply_to TEXT NOT NULL DEFAULT '[]',
    replaces TEXT NOT NULL DEFAULT '[]',
    next TEXT CHECK (next IS NULL OR next IN ('fix', 'verify', 'operator', 'later')),
    status TEXT,
    severity TEXT CHECK (severity IS NULL OR severity IN ('red', 'yellow', 'green')),
    proof TEXT NOT NULL DEFAULT '[]',
    data TEXT,
    author TEXT NOT NULL,
    step_id INTEGER REFERENCES steps(id) ON DELETE CASCADE,
    ordinal INTEGER NOT NULL,
    round INTEGER NOT NULL,
    at INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX statements_ref ON statements(run_id, ref);
  CREATE UNIQUE INDEX statements_step_ordinal ON statements(step_id, ordinal);
  CREATE INDEX statements_round ON statements(run_id, round);
  `,
];
