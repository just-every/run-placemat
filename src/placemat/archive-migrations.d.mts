import type { ArchivePolicy, MigrationReplay } from '../modules/portability/index.mjs'
export function additiveArchiveMigration(
 db: D1Database,
 policy: ArchivePolicy,
 migrations: Array<{name: string; sha256: string; sql: string}>
): Promise<MigrationReplay>
