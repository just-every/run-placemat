import type { Guest } from '../model'

type GuestRow={id:string;version:number;data:string}
type GuestWrite={guest:Guest;prior?:GuestRow;hashes:string[];changed:boolean}

/** Fence the guest set because another import can change identity matches independently of the floor. */
export function guestChanges(db:D1Database,changes:GuestWrite[],versions:{id:string;version:number}[]){
 if(!changes.length)return []
 const payload=JSON.stringify(changes.map(({guest,prior,hashes,changed})=>({id:guest.id,data:JSON.stringify(guest),version:prior?.version??null,before:prior?.data??null,hashes,changed})))
 return [
  db.prepare(`WITH expected AS (SELECT value->>'id' AS id,value->>'version' AS version FROM json_each(?))
   INSERT INTO pm_assertions(ok)
   SELECT CASE WHEN (SELECT COUNT(*) FROM pm_guests)=(SELECT COUNT(*) FROM expected)
    AND NOT EXISTS(
     SELECT 1 FROM expected
     LEFT JOIN pm_guests g ON g.id=expected.id AND g.version=expected.version
     WHERE g.id IS NULL
    )
    AND NOT EXISTS(
    SELECT 1 FROM json_each(?) c LEFT JOIN pm_guests g ON g.id=c.value->>'id'
    WHERE (c.value->>'version' IS NULL AND g.id IS NOT NULL)
       OR (c.value->>'version' IS NOT NULL AND (g.id IS NULL OR g.version!=c.value->>'version' OR g.data!=c.value->>'before'))
       OR EXISTS(SELECT 1 FROM pm_erased WHERE identity_hash IN (SELECT value FROM json_each(c.value->'hashes')))
   ) THEN 1 ELSE 0 END`).bind(JSON.stringify(versions),payload),
  db.prepare(`INSERT INTO pm_guests(id,version,data)
   SELECT value->>'id',1,value->>'data' FROM json_each(?) WHERE value->>'changed'=1
   ON CONFLICT(id) DO UPDATE SET version=pm_guests.version+1,data=excluded.data`).bind(payload),
 ]
}
