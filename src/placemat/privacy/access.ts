import {guestSmsEvidence} from '../guest-sms'
import {readBookingMail} from '../booking-management-mail-store'
import {id,type Actor} from '../model'
import {load} from '../store'
import {needFacts,needsRevision} from '../needs'
import {event,guestRow,ownerFence,policy} from './store'
/** A subject export is assembled on demand; no downloadable copy remains in custody. */
export async function accessExport(db:D1Database,actor:Actor,guestId:unknown){
 const row=await guestRow(db,guestId),{state}=await load(db),bookings=state.bookings.filter(b=>b.guestId===row.id),ids=JSON.stringify(bookings.map(b=>b.id)),requestId=id(),at=new Date().toISOString()
 const query=async(sql:string)=>(await db.prepare(sql).bind(ids).all()).results
 const [contacts,payments,refunds,consents,feedbackVisits,feedbackMessages,reviews,reviewReports,reviewEvents]=await Promise.all([
  query('SELECT booking_id,data FROM pm_booking_contacts WHERE booking_id IN (SELECT value FROM json_each(?))'),
  query('SELECT id,booking_id,amount_cents,currency,state,created_at,paid_at FROM pm_payment_requests WHERE booking_id IN (SELECT value FROM json_each(?))'),
  query('SELECT id,booking_id,charge_id,amount_cents,status,processor_id,created_at FROM pm_refunds WHERE booking_id IN (SELECT value FROM json_each(?))'),
  query('SELECT id,booking_id,policy_id,accepted_at,review_text FROM pm_fee_consents WHERE booking_id IN (SELECT value FROM json_each(?))'),
  query('SELECT id,booking_id,visit_date,rating,comment,submitted_at,withdrawn_at,case_state,due_at,outcome,closed_at FROM pm_feedback_visits WHERE booking_id IN (SELECT value FROM json_each(?))'),
  query('SELECT m.id,m.visit_id,m.author,m.message,m.at,m.state FROM pm_feedback_messages m JOIN pm_feedback_visits v ON v.id=m.visit_id WHERE v.booking_id IN (SELECT value FROM json_each(?))'),
  query('SELECT * FROM pm_reviews WHERE booking_id IN (SELECT value FROM json_each(?))'),
  query('SELECT r.* FROM pm_review_reports r JOIN pm_reviews v ON v.id=r.review_id WHERE v.booking_id IN (SELECT value FROM json_each(?))'),
  query('SELECT * FROM pm_review_events WHERE booking_id IN (SELECT value FROM json_each(?))')])
 await db.batch([ownerFence(db,actor),db.prepare('INSERT INTO pm_privacy_requests(id,guest_id,kind,state,actor_id,created_at,completed_at) VALUES(?,?,?, ?,?,?,?)').bind(requestId,row.id,'access','completed',actor.id,at,at),event(db,actor,requestId,'access.exported'),db.prepare('DELETE FROM pm_assertions')])
 const returnOffers=(await db.prepare(`SELECT o.id,o.perk,o.expires_on,o.timezone,r.id AS recovery_id,o.issued_at,
  CASE WHEN v.value IS NOT NULL THEN o.booking_id END AS booking_id,
  CASE WHEN v.value IS NOT NULL THEN o.visit_at END AS visit_at,o.redeemed_at
  FROM pm_return_offers o LEFT JOIN pm_feedback_visits r ON r.id=o.recovery_id AND r.guest_id=o.guest_id
  LEFT JOIN json_each(?) v ON v.value=o.booking_id WHERE o.guest_id=? ORDER BY o.issued_at,o.id`).bind(ids,row.id).all()).results
 const dinerAccounts=(await db.prepare('SELECT DISTINCT a.id,a.email,a.created_at,a.updated_at,a.favorite,a.preferences FROM pm_diner_accounts a JOIN pm_diner_bookings b ON b.account_id=a.id WHERE b.guest_id=?').bind(row.id).all()).results
 const bookingMail=(await readBookingMail(db,actor)).filter(m=>bookings.some(b=>b.id===m.bookingId))
 const checkSplits=(await db.prepare(`SELECT c.reference,c.checked_at,s.id AS split_id,s.amount_cents,e.action,e.at
  FROM pm_pos_match_events e JOIN pm_pos_check_splits s ON s.id=e.split_id JOIN pm_pos_checks c ON c.id=s.check_id
  WHERE e.guest_id IN (SELECT id FROM pm_guests WHERE id=? OR json_extract(data,'$.mergedInto')=?) ORDER BY c.checked_at,s.id,e.revision`).bind(row.id,row.id).all()).results
 return {smsPermissions:await guestSmsEvidence(db,row.id),bookingMail,reviews:{reviews,reports:reviewReports,events:reviewEvents},feedback:{visits:feedbackVisits,messages:feedbackMessages},returnOffers,dinerAccounts,requestId,exportedAt:at,guest:row.guest,bookings:bookings.map(b=>({id:b.id,serviceId:b.serviceId,startAt:b.startAt,endAt:b.endAt,partySize:b.partySize,status:b.status,feedbackEmailConsent:b.feedbackEmailConsent,requests:b.requests,needs:needFacts(b),revision:needsRevision(b)})),contacts:contacts.map((r:any)=>({bookingId:r.booking_id,...JSON.parse(r.data)})),inquiries:(state.inquiries??[]).filter(i=>i.guestId===row.id).map(i=>({id:i.id,status:i.status,requests:i.requests,messages:i.messages})),waitlist:state.waitlist.filter(w=>w.guestId===row.id).map(w=>({id:w.id,status:w.status,partySize:w.partySize,contactConsent:w.contactConsent,history:w.history})),financial:{payments,refunds,consents,checkSplits,retention:await policy(db)},scope:'This venue only. No provider credentials, other guests or staff-only service notes are included.'}
}
