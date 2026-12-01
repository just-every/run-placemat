-- Keep the consent record portable without restoring live account authority.
ALTER TABLE pm_feedback_visits ADD COLUMN private_consented_at TEXT;
UPDATE pm_feedback_visits
 SET private_consented_at=(SELECT consented_at FROM pm_feedback_diner WHERE visit_id=pm_feedback_visits.id)
 WHERE EXISTS(SELECT 1 FROM pm_feedback_diner WHERE visit_id=pm_feedback_visits.id);
