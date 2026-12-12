// Run the emitted Worker and the installed CLI against the same disposable D1.
// Never open the developer's checkout state, settings, or export directory.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cp, mkdir, mkdtemp, readFile, readdir, rename, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { Miniflare, convertV4MiniflareOptions } from 'miniflare'

export async function recoveryWorker(origin, exercise) {
 const root = await mkdtemp(join(tmpdir(), 'placemat-recovery-'))
 try {
  // rer validates the declared documentation and acceptance inputs even for local exports.
  const { documentation, acceptance } = JSON.parse(await readFile('OPERATIONS.json', 'utf8'))
  const inputs = [documentation.document, acceptance.document, 'pnpm-lock.yaml', 'scripts', 'src', 'migrations']
  for (const path of await readdir('.')) {
   if (/^[\w-]+\.jsonc?$/.test(path) || inputs.includes(path)) {
    await cp(path, join(root, path), { recursive: true })
   }
  }
  await symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir')
  await mkdir(join(root, 'exports'))
  // Verify owns a lock in the source checkout. Each CLI command here must
  // acquire and release the disposable installation's own operation lock.
  const env = { ...process.env, CI: 'true', WRANGLER_SEND_METRICS: 'false', CLOUDFLARE_CF_FETCH_ENABLED: 'false' }
  delete env.RER_LOCAL_OPERATION
  const run = (command, ...args) => execFileSync(resolve('node_modules/.bin', command), args, {
   cwd: root, stdio: ['ignore', 'ignore', 'inherit'], env,
  })
  run('wrangler', 'd1', 'migrations', 'apply', 'foundation', '--local', '--persist-to', '.wrangler/state', '--config', 'wrangler.jsonc')
  const dist = resolve('dist/server')
  const config = JSON.parse(await readFile(join(dist, 'wrangler.json'), 'utf8'))
  const assets = (await readdir(join(dist, 'assets'))).filter(file => file.endsWith('.js'))
  const modules = [config.main, ...assets.map(file => 'assets/' + file)].map(file => ({ type: 'ESModule', path: join(dist, file) }))
  async function serve(bindings, visit) {
   const options = convertV4MiniflareOptions({
    host: '127.0.0.1', port: 0, upstream: origin, modulesRoot: dist, modules, bindings,
    compatibilityDate: config.compatibility_date, compatibilityFlags: config.compatibility_flags,
    d1Databases: { DB: config.d1_databases[0].database_id },
    outboundService: async () => { throw Error('Unexpected outbound request') },
   })
   const mf = new Miniflare({ ...options, resourcePersistencePath: join(root, '.wrangler/state/v3') })
   try {
    const db = await mf.getD1Database('DB')
    const request = (path, { method = 'GET', body, as, headers } = {}) => mf.dispatchFetch(origin + path, {
     method, redirect: 'manual', body: JSON.stringify(body),
     headers: { origin, host: new URL(origin).host, 'content-type': 'application/json', ...(as && { cookie: as }), ...headers },
    })
    const api = async (path, body, options) => {
     const response = await request(path, { method: body === undefined ? 'GET' : 'POST', body, ...options })
     assert.equal(response.status, 200, path)
     return response.json()
    }
    return await visit({ db, request, api })
   } finally { await mf.dispose() }
  }
  async function roundTrip() {
   const file = 'exports/venue.rer'
   run('rer', 'export', '--output', file)
   const records = (await readFile(join(root, file), 'utf8')).trim().split('\n').map(JSON.parse)
   const rows = records.flatMap(record => record.items ?? []).filter(item => item.kind === 'row')
   for (const table of ['agent_door_installer_grants', 'oa_operators', 'oa_sessions', 'oa_owner_signins', 'oa_owner_mailboxes', 'oa_local_mail_authority']) {
    assert.ok(records[0].excludedTables.includes(table), table)
    assert.ok(!rows.some(item => item.table === table), table)
   }
   await rename(join(root, '.wrangler/state'), join(root, 'original'))
   run('rer', 'import', '--input', file, '--journal', file, '--yes')
   return rows.filter(item => item.table === 'agent_door_access_revocations').map(item => item.row)
  }
  await exercise({ serve, roundTrip })
 } finally { await rm(root, { recursive: true, force: true }) }
}
