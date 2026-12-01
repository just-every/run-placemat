CREATE TABLE pm_experience_ticket_scope (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  scope TEXT NOT NULL
);

INSERT INTO pm_experience_ticket_scope (id, scope) VALUES (1, lower(hex(randomblob(32))));
