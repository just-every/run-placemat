CREATE TABLE pm_return_offers (
 id TEXT PRIMARY KEY,
 guest_id TEXT NOT NULL REFERENCES pm_guests(id) ON DELETE CASCADE,
 perk TEXT NOT NULL CHECK(length(trim(perk)) BETWEEN 1 AND 500),
 expires_on TEXT NOT NULL,
 timezone TEXT NOT NULL,
 recovery_id TEXT REFERENCES pm_feedback_visits(id) ON DELETE CASCADE,
 issued_at TEXT NOT NULL,
 issued_by TEXT NOT NULL,
 booking_id TEXT,
 visit_at TEXT,
 redeemed_at TEXT,
 redeemed_by TEXT,
 CHECK((booking_id IS NULL AND visit_at IS NULL AND redeemed_at IS NULL AND redeemed_by IS NULL)
    OR (booking_id IS NOT NULL AND visit_at IS NOT NULL AND redeemed_at IS NOT NULL AND redeemed_by IS NOT NULL))
);
CREATE INDEX pm_return_offers_guest ON pm_return_offers(guest_id,issued_at,id);
