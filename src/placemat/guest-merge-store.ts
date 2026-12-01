import type {Actor,State} from './model'

/** Guest identity changes and saved segment definitions stay manager-only in audit views. */
export function filterPrivateGuestAudit(state:State,actor:Actor):State {
 if(!actor.agent&&!actor.deviceId&&['owner','admin'].includes(actor.role))return state
 state.audit=state.audit.filter(event=>!['guest.merge','guest.unmerge','guest.segment.save'].includes(event.action))
 return state
}
export async function readMergeJournal(db:D1Database,guestId:string){
 const rows=await db.prepare("SELECT data FROM pm_guest_merges WHERE json_extract(data,'$.guestId')=? OR json_extract(data,'$.duplicateId')=? ORDER BY rowid DESC").bind(guestId,guestId).all<{data:string}>()
 return rows.results.map(row=>JSON.parse(row.data))
}
