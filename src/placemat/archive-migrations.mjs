import { catalogue, policy as archiveConfig } from '../modules/portability/catalogue.mjs'
import { canonicalJson, sha256 } from '../modules/portability/hash.mjs'
import { destinationLedger, matchMigrationLedger } from '../modules/portability/ledgers.mjs'
import { PortabilityError } from '../modules/portability/storage.mjs'

// These migrations only add tables or append the known custody columns.
// Installation-private tables contribute no archived schema.
const custodyMigration = '0063_agent_door_custody.sql'
const custodyColumns = new Map([
 ['agent_door_agents', ', tombstone TEXT'],
 ['agent_door_calls', ', expires_at INTEGER'],
])

const additiveTables = new Map([
 ['0059_return_offers.sql', ['pm_return_offers']],
 ['0060_guest_sms_permissions.sql', ['pm_guest_sms_permissions']],
 ['0061_group_benchmark.sql', []],
 ['0062_pos_check_matches.sql', ['pm_pos_checks', 'pm_pos_check_splits', 'pm_pos_match_events']],
 [custodyMigration, ['agent_door_retired_refs']],
])

export async function additiveArchiveMigration(db,policy,migrations){
 const files=new Map(migrations.map(file=>[file.name,file]))
 const ledger=await destinationLedger(db)
 const names=ledger?matchMigrationLedger(ledger,migrations):[]
 if(!names.length||names.some((name,index)=>name!==migrations[index].name))
  throw new PortabilityError('schema_mismatch')

 const {tables}=await catalogue(db,archiveConfig(policy))
 return {
  names,sha256:name=>files.get(name)?.sha256,statements:name=>[files.get(name).sql],
  async schemaAfter(history){
   if(history.some((name,index)=>name!==names[index]))return ''
   const additional=names.slice(history.length)
   if(additional.some(name=>!additiveTables.has(name)))return ''
   const addedTables=new Set(additional.flatMap(name=>additiveTables.get(name)))
   const beforeCustody=additional.includes(custodyMigration)
   const schema=tables.filter(table=>!addedTables.has(table.name)).map(({name,sql})=>{
    const column=beforeCustody && custodyColumns.get(name)
    if(column)sql=sql.replace(column,'')
    return {name,sql}
   })
   return sha256(canonicalJson(schema))
  },
 }
}
