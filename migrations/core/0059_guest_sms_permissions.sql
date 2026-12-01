CREATE TABLE pm_guest_sms_permissions (
 guest_id TEXT NOT NULL REFERENCES pm_guests(id),
 phone TEXT NOT NULL,
 purpose TEXT NOT NULL CHECK(purpose IN ('reservation', 'marketing')),
 booking_id TEXT NOT NULL,
 granted_at TEXT NOT NULL,
 policy TEXT NOT NULL CHECK(policy='booking-sms-v1'),
 withdrawn_at TEXT,
 withdrawal_source TEXT CHECK(withdrawal_source IN ('guest-preferences', 'guest-merge')),
 historical INTEGER NOT NULL DEFAULT 0 CHECK(historical IN (0, 1)),
 CHECK((withdrawn_at IS NULL) = (withdrawal_source IS NULL)),
 PRIMARY KEY (guest_id, phone, purpose)
);

CREATE TABLE pm_guest_sms_links (
 token_hash TEXT PRIMARY KEY,
 booking_id TEXT NOT NULL UNIQUE,
 guest_id TEXT NOT NULL REFERENCES pm_guests(id),
 phone TEXT NOT NULL
);
CREATE INDEX pm_guest_sms_links_guest ON pm_guest_sms_links(guest_id);
