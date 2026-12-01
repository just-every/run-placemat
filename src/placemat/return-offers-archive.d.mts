import type {ArchivePolicy,MigrationReplay} from '../modules/portability/index.mjs'

export function returnOfferMigration(
 db:D1Database,
 policy:ArchivePolicy,
 migrations:{name:string;sha256:string;sql:string}[],
):Promise<MigrationReplay>
