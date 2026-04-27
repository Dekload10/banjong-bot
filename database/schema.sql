CREATE TABLE daily_tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL,
    user_name TEXT,
    task_detail TEXT,
    blockers TEXT,
    task_date DATE DEFAULT (DATE('now', 'localtime')),
    created_at DATETIME DEFAULT (DATETIME('now', 'localtime'))
);

CREATE TABLE team_members (
    user_id TEXT PRIMARY KEY,
    display_name TEXT,
    role TEXT
);
