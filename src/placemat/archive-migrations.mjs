import { catalogue, policy as archiveConfig } from '../modules/portability/catalogue.mjs'
import { canonicalJson, sha256 } from '../modules/portability/hash.mjs'
import { destinationLedger, matchMigrationLedger } from '../modules/portability/ledgers.mjs'
import { PortabilityError } from '../modules/portability/storage.mjs'

// These migrations only add tables or append the known custody columns.
// Installation-private tables contribute no archived schema.
const custodyMigration = '0063_agent_door_custody.sql'
const dependencyMigration = '0064_dependency_keys_sealed.sql'
const addedColumns = new Map([
 [custodyMigration, [
  ['agent_door_agents', ', tombstone TEXT'],
  ['agent_door_calls', ', expires_at INTEGER'],
 ]],
 [dependencyMigration, [
  ['rer_dependency_installation', ', keys_sealed INTEGER NOT NULL DEFAULT 0 CHECK(keys_sealed IN (0,1))'],
  ['rer_dependency_installation', ", key_ids TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(key_ids) AND json_type(key_ids)='array')"],
 ]],
])

const additiveTables = new Map([
 ['0059_return_offers.sql', ['pm_return_offers']],
 ['0060_guest_sms_permissions.sql', ['pm_guest_sms_permissions']],
 ['0061_group_benchmark.sql', []],
 ['0062_pos_check_matches.sql', ['pm_pos_checks', 'pm_pos_check_splits', 'pm_pos_match_events']],
 [custodyMigration, ['agent_door_retired_refs']],
 [dependencyMigration, []],
 ['0065_owner_mail_proof.sql', []],
 ['0066_agent_installer_grants.sql', []],
 ['0067_agent_access_revocations.sql', ['agent_door_access_revocations']],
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
  // This bridge attests schema only. It cannot vouch for any existing row as seed data.
  rowImages:()=>new Map(),
  async schemaAfter(history){
   if(history.some((name,index)=>name!==names[index]))return ''
   const additional=names.slice(history.length)
   if(additional.some(name=>!additiveTables.has(name)))return ''
   const addedTables=new Set(additional.flatMap(name=>additiveTables.get(name)))
   const columns=additional.flatMap(name=>addedColumns.get(name)??[])
   const schema=tables.filter(table=>!addedTables.has(table.name)).map(({name,sql})=>{
    for(const [table,column] of columns)if(table===name)sql=sql.replace(column,'')
    return {name,sql}
   })
   return sha256(canonicalJson(schema))
  },
 }
}
