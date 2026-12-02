import { policy as archiveConfig, schemaIdentity } from '../modules/portability/catalogue.mjs'
import { destinationLedger, matchMigrationLedger } from '../modules/portability/ledgers.mjs'
import { PortabilityError } from '../modules/portability/storage.mjs'

// Later migrations only add empty tables. Capability tables excluded from the
// archive still have migration history, but contribute no archived schema.
const additiveTables = new Map([
 ['0059_return_offers.sql', ['pm_return_offers']],
 ['0060_guest_sms_permissions.sql', ['pm_guest_sms_permissions']],
 ['0061_group_benchmark.sql', []],
 ['0062_pos_check_matches.sql', ['pm_pos_checks', 'pm_pos_check_splits', 'pm_pos_match_events']],
 // Business retirement tombstones are durable and travel in new archives.
 ['0063_business_retired.sql', ['bs_retired']],
])

export async function additiveArchiveMigration(db,policy,migrations){
 const files=new Map(migrations.map(file=>[file.name,file]))
 const ledger=await destinationLedger(db)
 const names=ledger?matchMigrationLedger(ledger,migrations):[]
 if(!names.length||names.some((name,index)=>name!==migrations[index].name))
  throw new PortabilityError('schema_mismatch')

 return {
  names,sha256:name=>files.get(name)?.sha256,statements:name=>[files.get(name).sql],
  async schemaAfter(history){
   if(history.some((name,index)=>name!==names[index]))return ''
   const additional=names.slice(history.length)
   if(additional.some(name=>!additiveTables.has(name)))return ''
   const excludeTables=[...policy.excludeTables,...additional.flatMap(name=>additiveTables.get(name))]
   return schemaIdentity(db,archiveConfig({...policy,excludeTables}))
  },
 }
}
