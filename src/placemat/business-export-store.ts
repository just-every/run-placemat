import {businessCsv,type BusinessPerformanceReport,type BusinessFinancialRecords} from './business-export'
import {emptyState,type Guest,type State} from './model'

/** One D1 batch keeps venue, guest, journal and financial records in the same read transaction. */
export async function readBusinessCsv(db:D1Database,kind:string):Promise<string>{
 if(kind==='pos-check-splits'){
  const {results:posCheckSplits}=await db.prepare(`SELECT c.group_id,c.id AS check_id,c.position AS check_position,c.reference,c.local_date,c.table_id,c.table_label,c.checked_at,c.recorded_at,c.recorded_by,
   s.id AS split_id,s.position AS split_position,s.amount_cents,e.revision,e.action,e.guest_id,e.booking_id,e.actor_id,e.at,e.reason
   FROM pm_pos_checks c JOIN pm_pos_check_splits s ON s.check_id=c.id LEFT JOIN pm_pos_match_events e ON e.split_id=s.id
   ORDER BY c.recorded_at,c.group_id,c.position,s.position,e.revision`).all()
  return businessCsv(emptyState(),[],kind,[],[],{posCheckSplits,paymentRequests:[],refundCharges:[],refunds:[],refundEvents:[]})
 }
 const [guestSmsPermissions,groupGuestConsent,bookingMail,bookingMailEvents,reviews,reviewReports,reviewEvents,feedbackVisits,feedbackMessages,returnOffers,dinerAccounts,dinerBookings,paymentCases,paymentReviews,accountingExports,moneyItems,moneyReceipts,moneyPayouts,moneyAdjustments,floor,people,merges,reports,payments,charges,refunds,events,contacts,links,admins,notices,webhooks,followups,feePolicies,feeConsents,feeAssessments,feeEvents,feeDisputes,cardCollections,cardGuarantees,reportSchedules,reportDeliveries]=await db.batch<{data:string}>([
  db.prepare('SELECT * FROM pm_guest_sms_permissions ORDER BY guest_id,phone,purpose'),
  db.prepare('SELECT * FROM pm_group_guests ORDER BY account_id'),
  db.prepare('SELECT m.*,s.status,s.occurred_at,s.event_id FROM pm_booking_mail m LEFT JOIN rer_mail_event_states s ON s.provider=m.provider AND s.tenant_id=m.tenant_id AND s.event_namespace=m.event_namespace AND s.provider_message_id=m.provider_message_id AND s.recipient=m.recipient ORDER BY m.delivery_id'),
  db.prepare('SELECT provider,tenant_id,event_namespace,event_id,fingerprint,event_json FROM rer_mail_event_receipts ORDER BY provider,tenant_id,event_namespace,event_id'),
  db.prepare('SELECT * FROM pm_reviews ORDER BY published_at,id'),
  db.prepare('SELECT * FROM pm_review_reports ORDER BY at,id'),
  db.prepare('SELECT * FROM pm_review_events ORDER BY at,id'),
  db.prepare('SELECT * FROM pm_feedback_visits ORDER BY created_at,id'),
  db.prepare('SELECT * FROM pm_feedback_messages ORDER BY at,id'),
  db.prepare('SELECT * FROM pm_return_offers ORDER BY issued_at,id'),
  db.prepare('SELECT * FROM pm_diner_accounts ORDER BY id'),
  db.prepare('SELECT * FROM pm_diner_bookings ORDER BY account_id,booking_id'),
  db.prepare('SELECT * FROM pm_payment_cases ORDER BY opened_at,id'),
  db.prepare('SELECT * FROM pm_payment_reviews ORDER BY created_at,id'),
  db.prepare('SELECT * FROM pm_accounting_exports ORDER BY created_at,id'),
  db.prepare('SELECT * FROM pm_money_items ORDER BY recorded_at,source_id'),
  db.prepare('SELECT * FROM pm_money_receipts ORDER BY received_at,event_id'),
  db.prepare('SELECT * FROM pm_money_payouts ORDER BY recorded_at,id'),
  db.prepare('SELECT * FROM pm_money_adjustments ORDER BY recorded_at,id'),
  db.prepare('SELECT data FROM pm_state WHERE id=1'),
  db.prepare('SELECT data FROM pm_guests ORDER BY id'),
  db.prepare('SELECT data FROM pm_guest_merges ORDER BY id'),
  db.prepare('SELECT id,service_id,published_at,published_by,floor_version,data FROM pm_performance_reports ORDER BY published_at,id'),
  db.prepare('SELECT * FROM pm_payment_requests ORDER BY created_at,id'),
  db.prepare('SELECT * FROM pm_refund_charges ORDER BY synced_at,charge_id'),
  db.prepare('SELECT * FROM pm_refunds ORDER BY created_at,id'),
  db.prepare('SELECT * FROM pm_refund_events ORDER BY id'),
  db.prepare('SELECT * FROM pm_booking_contacts ORDER BY booking_id'),
  db.prepare('SELECT id,name,origin,ceiling,joined_at,revoked_at FROM pm_group_links ORDER BY joined_at,id'),
  db.prepare('SELECT operator_id,venue_id,rights,granted_by,granted_at FROM pm_group_admins ORDER BY operator_id,venue_id'),
  db.prepare('SELECT * FROM pm_refund_notices ORDER BY requested_at,id'),
  db.prepare('SELECT id,event_id,refund_id,event_type,processor_status,received_at FROM pm_refund_webhooks ORDER BY id'),
  db.prepare('SELECT * FROM pm_refund_followups ORDER BY created_at,refund_id'),
  db.prepare('SELECT * FROM pm_fee_policies ORDER BY version'),
  db.prepare('SELECT * FROM pm_fee_consents ORDER BY recorded_at,id'),
  db.prepare('SELECT * FROM pm_fee_assessments ORDER BY created_at,id'),
  db.prepare('SELECT * FROM pm_fee_events ORDER BY id'),
  db.prepare('SELECT * FROM pm_fee_disputes ORDER BY at,id'),
  db.prepare('SELECT * FROM pm_stripe_collections ORDER BY created_at,id'),
  db.prepare('SELECT * FROM pm_card_guarantees ORDER BY created_at,id'),
  db.prepare('SELECT id,owner_id,recipient_id,report_kind,service_id,venues,timezone,next_at,approved_at,enabled FROM pm_report_schedules ORDER BY approved_at,id'),
  db.prepare('SELECT * FROM pm_report_deliveries ORDER BY due_at,id'),
 ])
 const state:State=floor.results[0]?JSON.parse(floor.results[0].data):emptyState()
 const guests:Guest[]=people.results.map(row=>JSON.parse(row.data))
 const finance={guestSmsPermissions:guestSmsPermissions.results,groupGuestConsent:groupGuestConsent.results,bookingMail:bookingMail.results,bookingMailEvents:bookingMailEvents.results,reviews:reviews.results,reviewReports:reviewReports.results,reviewEvents:reviewEvents.results,feedbackVisits:feedbackVisits.results,feedbackMessages:feedbackMessages.results,returnOffers:returnOffers.results,dinerAccounts:dinerAccounts.results,dinerBookings:dinerBookings.results,paymentCases:paymentCases.results,paymentReviews:paymentReviews.results,accountingExports:accountingExports.results,moneyItems:moneyItems.results,moneyReceipts:moneyReceipts.results,moneyPayouts:moneyPayouts.results,moneyAdjustments:moneyAdjustments.results,reportSchedules:reportSchedules.results,reportDeliveries:reportDeliveries.results,cardGuarantees:cardGuarantees.results,cardCollections:cardCollections.results,feePolicies:feePolicies.results,feeConsents:feeConsents.results,feeAssessments:feeAssessments.results,feeEvents:feeEvents.results,feeDisputes:feeDisputes.results,paymentRequests:payments.results,refundCharges:charges.results,refunds:refunds.results,refundEvents:events.results,refundNotices:notices.results,refundWebhooks:webhooks.results,refundFollowups:followups.results,bookingContacts:contacts.results,groupLinks:links.results,groupAdmins:admins.results} as unknown as BusinessFinancialRecords
 return businessCsv(state,guests,kind,reports.results as unknown as BusinessPerformanceReport[],merges.results.map(row=>JSON.parse(row.data)),finance)
}
