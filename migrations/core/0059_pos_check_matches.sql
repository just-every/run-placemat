CREATE TABLE pm_pos_checks (
 id TEXT PRIMARY KEY NOT NULL,
 group_id TEXT NOT NULL,
 position INTEGER NOT NULL CHECK(position > 0),
 reference TEXT NOT NULL,
 local_date TEXT NOT NULL,
 table_id TEXT NOT NULL,
 table_label TEXT NOT NULL,
 checked_at TEXT NOT NULL,
 recorded_at TEXT NOT NULL,
 recorded_by TEXT NOT NULL,
 UNIQUE(local_date, reference),
 UNIQUE(group_id, position)
);

CREATE TABLE pm_pos_check_splits (
 id TEXT PRIMARY KEY NOT NULL,
 check_id TEXT NOT NULL REFERENCES pm_pos_checks(id),
 position INTEGER NOT NULL CHECK(position > 0),
 amount_cents INTEGER NOT NULL CHECK(amount_cents BETWEEN 1 AND 100000000),
 UNIQUE(check_id, position)
);

CREATE TABLE pm_pos_match_events (
 split_id TEXT NOT NULL REFERENCES pm_pos_check_splits(id),
 revision INTEGER NOT NULL CHECK(revision > 0),
 action TEXT NOT NULL CHECK(action IN ('matched','reversed')),
 guest_id TEXT REFERENCES pm_guests(id) ON DELETE SET NULL,
 booking_id TEXT,
 actor_id TEXT NOT NULL,
 at TEXT NOT NULL,
 reason TEXT NOT NULL DEFAULT '',
 PRIMARY KEY(split_id, revision)
);

CREATE INDEX pm_pos_match_events_guest ON pm_pos_match_events(guest_id);
