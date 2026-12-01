ALTER TABLE pm_feedback_visits ADD COLUMN return_booking_id TEXT;
CREATE UNIQUE INDEX pm_feedback_return_booking ON pm_feedback_visits(return_booking_id);

-- Explicit permission for private thread contact is local to a verified diner account.
CREATE TABLE pm_feedback_diner (
 visit_id TEXT PRIMARY KEY REFERENCES pm_feedback_visits(id) ON DELETE CASCADE,
 account_id TEXT NOT NULL REFERENCES pm_diner_accounts(id) ON DELETE CASCADE,
 consented_at TEXT NOT NULL
);
CREATE TRIGGER pm_feedback_diner_guest_change AFTER UPDATE OF guest_id,withdrawn_at ON pm_feedback_visits
WHEN NEW.guest_id!=OLD.guest_id OR NEW.withdrawn_at IS NOT NULL BEGIN
 DELETE FROM pm_feedback_diner WHERE visit_id=NEW.id;
END;
CREATE TRIGGER pm_feedback_diner_guest_contact AFTER UPDATE OF data ON pm_guests
WHEN json_extract(NEW.data,'$.erased')=1 OR json_extract(NEW.data,'$.mergedInto') IS NOT NULL
 OR json_extract(NEW.data,'$.email') IS NOT json_extract(OLD.data,'$.email')
 OR json_extract(NEW.data,'$.name') IS NOT json_extract(OLD.data,'$.name')
 OR json_extract(NEW.data,'$.phone') IS NOT json_extract(OLD.data,'$.phone') BEGIN
 DELETE FROM pm_feedback_diner WHERE visit_id IN (SELECT id FROM pm_feedback_visits WHERE guest_id=NEW.id);
END;
CREATE TRIGGER pm_feedback_diner_contact_insert AFTER INSERT ON pm_booking_contacts BEGIN
 DELETE FROM pm_feedback_diner WHERE visit_id IN (SELECT id FROM pm_feedback_visits WHERE booking_id=NEW.booking_id);
END;
CREATE TRIGGER pm_feedback_diner_contact_update AFTER UPDATE ON pm_booking_contacts
WHEN NEW.data!=OLD.data OR NEW.guest_id!=OLD.guest_id BEGIN
 DELETE FROM pm_feedback_diner WHERE visit_id IN (SELECT id FROM pm_feedback_visits WHERE booking_id=NEW.booking_id);
END;
CREATE TRIGGER pm_feedback_diner_contact_delete AFTER DELETE ON pm_booking_contacts BEGIN
 DELETE FROM pm_feedback_diner WHERE visit_id IN (SELECT id FROM pm_feedback_visits WHERE booking_id=OLD.booking_id);
END;
CREATE TRIGGER pm_feedback_diner_booking_change AFTER UPDATE OF data ON pm_state BEGIN
 DELETE FROM pm_feedback_diner WHERE visit_id IN (
 SELECT v.id FROM pm_feedback_visits v JOIN pm_feedback_diner d ON d.visit_id=v.id
 WHERE NOT EXISTS (SELECT 1 FROM json_each(NEW.data,'$.bookings') b
 WHERE json_extract(b.value,'$.id')=v.booking_id AND json_extract(b.value,'$.guestId')=v.guest_id
 AND json_extract(b.value,'$.status')='completed'));
END;
-- An identity split must not expose another guest's reservation through an old thread.
CREATE TRIGGER pm_feedback_return_booking_change AFTER UPDATE OF data ON pm_state BEGIN
 UPDATE pm_feedback_visits SET return_booking_id=NULL WHERE return_booking_id IS NOT NULL
 AND NOT EXISTS (SELECT 1 FROM json_each(NEW.data,'$.bookings') b
 WHERE json_extract(b.value,'$.id')=return_booking_id AND json_extract(b.value,'$.guestId')=guest_id);
END;
