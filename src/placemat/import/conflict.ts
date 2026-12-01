import type { D1Database } from './kit'
import { guestHasServiceLinksSql } from './adapter'

/** Check every remaining guest before the kit starts reversing its first batch. */
export async function undoConflict(db:D1Database,jobId:string):Promise<string|undefined>{
 const {results}=await db.prepare(`SELECT json_extract(g.data,'$.name') AS name,
  r.native_version<>g.version AS edited, ${guestHasServiceLinksSql('g.id')} AS linked
  FROM ik_provenance p JOIN pm_guests g ON g.id=p.target_id
  JOIN pm_import_guest_revisions r ON r.guest_id=g.id
  WHERE p.job_id=? AND p.target_kind='guest' AND p.reversed=0
    AND coalesce(json_extract(g.data,'$.erased'),0)=0 AND (edited OR linked)
  ORDER BY name LIMIT 2`).bind(jobId).all<{name:string; edited:number; linked:number}>()
 const first=results[0]
 if(!first)return
 const reason=first.edited?'was edited after import':'is linked to a booking, waitlist entry or privacy request'
 const others=results.length>1?' Other imported guests also have changes.':''
 return `Undo stopped. “${first.name}” ${reason}.${others} The guest and their changes are kept.`
}
