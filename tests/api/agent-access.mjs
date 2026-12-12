import assert from 'node:assert/strict'
import { createHash, randomUUID, webcrypto } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { unstable_splitSqlQuery } from 'wrangler'
import { installation } from './harness.mjs'
import { checkOwnerAccess } from './owner-access.mjs'
import { accessToken, autonomousPolicy, heldPolicy, policyEnvelope, signJws } from '../../src/modules/agent-door/conformance/crypto.mjs'

const origin = 'https://venue.example.test'
const email = 'owner@example.test'
const retirement = '/api/rer/agent-access/revoke'
const issuance = '/api/rer/agent-grants'
const retirementType = 'rer-agent-access-revocation+jwt'

async function pairing() {
 const pair = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
 const now = Date.parse('2030-01-02T12:00:00Z'), iat = now / 1000
 const signer = { privateKey: pair.privateKey, kid: 'synthetic-key', issuer: 'https://business.example.test', installationId: 'synthetic-installation' }
 const keys = { [signer.kid]: await webcrypto.subtle.exportKey('jwk', pair.publicKey) }
 const context = { signer, origin, now, business: 'synthetic-venue', person: { sub: 'synthetic-owner', email },
  agentId: 'synthetic-business-agent', consent: 'synthetic-consent', surface: { tools: [{ scope: 'operations:read' }, { scope: 'plans:prepare' }] }, revision: 0, seq: 0 }
 const bindings = { RER_OWNER_CLAIM_ISSUER: signer.issuer, RER_OWNER_CLAIM_INSTALLATION_ID: signer.installationId,
  RER_OWNER_CLAIM_PUBLIC_KEYS: JSON.stringify(keys), RER_BUSINESS_TRUST: JSON.stringify({ v: 1, issuer: signer.issuer, audience: origin, subject: signer.installationId, keys, email }) }
 const sign = (type, claims) => signJws(signer.privateKey, signer.kid, type, claims)
 const unsigned = { as: '' }
 async function adopt(h, document, overrides) {
  const { policy } = await policyEnvelope(context, document, overrides)
  return h.api('/api/rer/agent-policy', { policy }, unsigned)
 }
 async function pairVenue(h, document) {
  const settings = await sign('rer-business-settings+jwt', { v: 1, iss: signer.issuer, aud: origin, sub: signer.installationId,
   business: context.business, email, owner_id: context.person.sub, jti: randomUUID(), iat, exp: iat + 300, rev: 1, values: {}, logo: null, team: null })
  await h.api('/api/rer/business-settings', { settings }, unsigned)
  await adopt(h, document)
 }
 function retire(h, revocation) {
  return h.request(retirement, { method: 'POST', ...unsigned, body: { revocation } })
 }
 const claims = { iss: signer.issuer, aud: origin, business: context.business, installation_id: signer.installationId,
  token_id: randomUUID(), token_exp: iat + 300, iat, exp: iat + 60 }
 return { pairVenue, adopt, sign, retire, claims, context, token: overrides => accessToken(context, overrides),
  options: { entry: 'tests/api/clock-worker.mjs', origin, clock: () => now, bindings } }
}

function initialize(h, token) {
 return h.request('/mcp', { method: 'POST', as: '', headers: { authorization: 'Bearer ' + token },
  body: { jsonrpc: '2.0', id: randomUUID(), method: 'initialize', params: { protocolVersion: '2026-07-28' } } })
}

function mcp(h, token, name = 'placemat.workspace.revision', args = {}) {
 return h.request('/mcp', { method: 'POST', as: '', headers: { authorization: 'Bearer ' + token,
  'mcp-protocol-version': '2026-07-28', 'mcp-method': 'tools/call', 'mcp-name': name },
 body: { jsonrpc: '2.0', id: randomUUID(), method: 'tools/call', params: { name, arguments: args, _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' } } } })
}

async function allowed(h, token) {
 const response = await mcp(h, token)
 assert.equal(response.status, 200)
 const { result } = await response.json()
 assert.equal(result?.isError, false)
 assert.equal(typeof result.structuredContent.data.version, 'number')
}

async function denied(h, token) {
 const response = await mcp(h, token)
 assert.equal(response.status, 401)
 assert.match(response.headers.get('www-authenticate') ?? '', /^Bearer /)
 const body = await response.json()
 assert.equal(body.error.code, -32001)
 assert.equal(body.result, undefined)
}

export async function checkBearerRetirement(t) {
 const f = await pairing()
 f.options.bindings.MAIL_PROVIDER = 'none'
 const h = await installation(f.options)
 t.after(() => h.close())
 await f.pairVenue(h, autonomousPolicy())
 const status = await h.api('/agents/api/state')
 assert.equal(status.paired, true)
 assert.deepEqual(status.paused, { business: false, local: false })
 assert.equal(status.policy.business, f.context.business)
 assert.equal(status.policy.revision, 1)
 assert.equal(status.policy.complete, true)
 await h.api('/agents/api/state', undefined, { as: '', status: 401 })

 const first = await f.token({ jti: f.claims.token_id, exp: f.claims.token_exp })
 const sibling = await f.token()
 await h.api('/agents/api/state', undefined, { as: '', headers: { authorization: 'Bearer ' + first }, status: 403 })
 const local = (await h.api('/api/agent-keys', { name: 'Synthetic local agent' })).result.key
 await allowed(h, first)
 await allowed(h, sibling)
 await allowed(h, local)
 const otherKey = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
 const wrongSignature = await signJws(otherKey.privateKey, f.context.signer.kid, retirementType, f.claims)
 for (const candidate of [first, wrongSignature, ...await Promise.all([
  { aud: 'https://other.example.test' }, { installation_id: 'other-installation' }, { exp: f.claims.iat },
 ].map(delta => f.sign(retirementType, { ...f.claims, ...delta })))]) {
  assert.equal((await f.retire(h, candidate)).status, 403)
 }
 const otherBusiness = { ...f.claims, business: 'other-business' }
 assert.equal((await f.retire(h, await f.sign(retirementType, otherBusiness))).status, 409)
 await denied(h, await f.token({ business: 'other-business' }))
 await allowed(h, first)

 const signed = await f.sign(retirementType, f.claims)
 for (const response of await Promise.all([f.retire(h, signed), f.retire(h, signed)])) {
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { business: f.claims.business, installation_id: f.claims.installation_id, token_id: f.claims.token_id, revoked: true })
 }
 assert.equal((await f.retire(h, await f.sign(retirementType, { ...f.claims, token_exp: f.claims.token_exp - 1 }))).status, 409)
 await denied(h, first)
 await allowed(h, sibling)
 await allowed(h, local)
 assert.deepEqual(await h.api('/agents/api/state'), status)
 await h.restart({ retireSetup: true })
 await checkOwnerAccess(h, f)
 await denied(h, first)
 await allowed(h, sibling)

 const installerRequest = await f.sign('rer-agent-installer-grant+jwt', { v: 1, aud: origin + issuance,
  job: 'operations', scope: 'operations:read', agent: { id: 'synthetic-installer', name: 'Synthetic installer' },
  expires_in: 3600, iat: f.claims.iat, exp: f.claims.exp, jti: randomUUID() })
 for (const as of ['', h.cookie]) {
  const response = await h.request(issuance, { method: 'POST', as, body: { request: installerRequest } })
  assert.equal(response.status, 404)
  assert.equal(await response.text(), '')
 }

 // Even a matching installation grant stays unusable and outside the portable inventory.
 const installerToken = 'rerg_' + randomUUID().replaceAll('-', '') + randomUUID().replaceAll('-', '')
 const installerHash = createHash('sha256').update(installerToken).digest('hex')
 await h.db.prepare(`INSERT INTO agent_door_installer_grants
  (id,token_hash,request_jti,kid,agent,agent_name,job,scopes,sponsor,issued_at,expires_at)
  VALUES(?,?,?,?,?,?,?,?,?,?,?)`).bind('synthetic-grant', installerHash, randomUUID(), f.context.signer.kid,
  'installer:synthetic-installer', 'Synthetic installer', 'operations', '["operations:read"]',
  (await h.api('/api/state')).actor.id, f.context.now, f.context.now + 3600000).run()
 await denied(h, installerToken)
 const agents = await h.api('/agents/api/agents')
 assert.equal(agents.grants, undefined)
 const archive = await h.api('/api/backup')
 const inventory = archive[0].tables
 assert.equal(inventory.find(table => table.name === 'agent_door_access_revocations')?.count, 1)
 assert.ok(!inventory.some(table => table.name === 'agent_door_installer_grants'))
 assert.ok(!archive.some(part => part.items?.some(item => item.table === 'agent_door_installer_grants')))
 // Restore without Business trust. Verify the full outstanding denial before pairing again.
 const bindings = { MAIL_PROVIDER: 'none' }
 const restored = await installation({ ...f.options, bindings })
 t.after(() => restored.close())
 await restored.api('/api/restore', { archive, confirm: 'RESTORE' })
 assert.equal((await restored.db.prepare('SELECT count(*) AS n FROM agent_door_installer_grants').first()).n, 0)
 const { iss, aud, business, installation_id, token_id, token_exp } = f.claims
 assert.deepEqual((await restored.db.prepare('SELECT * FROM agent_door_access_revocations').all()).results,
  [{ issuer: iss, origin: aud, business, installation_id, token_id, token_exp }])
 assert.equal((await initialize(restored, sibling)).status, 401)
 Object.assign(bindings, f.options.bindings)
 await restored.restart({ retireSetup: true })
 await checkOwnerAccess(restored, f)
 // Initialize checks the bearer before agent admission, so native sponsor
 // identities generated in the recovery install cannot explain the denial.
 assert.equal((await initialize(restored, first)).status, 401)
 assert.equal((await initialize(restored, sibling)).status, 200)
 await denied(restored, sibling)
 await allowed(restored, await f.token({ act: { sub: 'synthetic-recovery-agent', name: 'Synthetic recovery agent' }, consent: randomUUID() }))
 await denied(restored, first)
 await denied(restored, sibling)
 await denied(restored, installerToken)
 await denied(restored, local)
 assert.deepEqual(await restored.api('/agents/api/state'), status)
 assert.equal(h.messages.length + restored.messages.length, 0)
 console.log('Placemat retires only the signed Business bearer and restores the denial without grants')
}

export async function checkHeldTenant(t) {
 const f = await pairing()
 const h = await installation(f.options)
 t.after(() => h.close())
 const policy = heldPolicy()
 policy.rules = policy.rules.filter(rule => rule.class === '*')
 await f.pairVenue(h, policy)
 const token = await f.token()
 await h.command('table.save', { label: 'Synthetic table', seats: 4, x: 25, y: 40 })
 const draft = await h.command('service.save', { name: 'Synthetic draft', startAt: '2030-01-05T18:00:00Z',
  endAt: '2030-01-05T22:00:00Z', turnMinutes: 60, coverLimit: 24 })
 const before = await h.api('/api/state')
 const args = { kind: 'service.publish', plan: { serviceId: draft.id }, reason: 'Synthetic preparation for native review',
  expected_revision: before.version, idempotency_key: randomUUID() }
 async function hold(input) {
  const response = await mcp(h, token, 'placemat.plans.prepare', input)
  assert.equal(response.status, 200)
  const { result } = await response.json()
  assert.equal(result?.resultType, 'input_required')
  assert.equal(result.structuredContent, undefined)
  const path = '/agents/api/approvals/' + result._meta['com.runeditrun/approval'].id
  const { approval } = await h.api(path)
  return { path, decision: { revision: approval.revision, summary_sha256: approval.summary_sha256 } }
 }
 const held = await hold(args)
 await h.api(held.path + '/approve', held.decision, { as: '', headers: { authorization: 'Bearer ' + token }, status: 403 })
 await h.api(held.path + '/approve', { ...held.decision, summary_sha256: 'wrong' }, { status: 409 })
 assert.deepEqual(await h.api('/api/state'), before)
 const { approval } = await h.api(held.path + '/approve', held.decision)
 assert.equal(approval.state, 'executed')
 assert.deepEqual(approval.approvals.map(mark => mark.person), [before.actor.id])
 const after = await h.api('/api/state')
 assert.equal(after.state.proposals.length, before.state.proposals.length + 1)
 assert.equal(after.state.proposals.at(-1).status, 'pending')
 assert.equal(after.state.services.find(service => service.id === draft.id).status, 'draft')

 const other = await hold({ ...args, expected_revision: after.version, idempotency_key: randomUUID() })
 // A later envelope for the same installation does not change its native Business pairing.
 const foreignContext = { ...f.context, business: 'other-business' }
 const foreignPolicy = await policyEnvelope(foreignContext, policy, { seq: 2 })
 await h.api('/api/rer/agent-policy', { policy: foreignPolicy.policy }, { as: '' })
 const noLongerBound = await h.api(other.path + '/approve', other.decision)
 assert.equal(noLongerBound.approval.state, 'refused')
 assert.equal(noLongerBound.approval.code, 'sponsor_unavailable')
 await denied(h, token)
 await denied(h, await accessToken(foreignContext))
 assert.deepEqual(await h.api('/api/state'), after)
 assert.equal(h.messages.length, 0)
 console.log('Placemat keeps Business-held preparation behind native approval and the live tenant binding')
}

export async function checkDenialRecovery(t) {
 const f = await pairing()
 const grantMigration = '0066_agent_installer_grants.sql', denialMigration = '0067_agent_access_revocations.sql'
 const earlier = await installation({ ...f.options, migrationHistory: { before: grantMigration } })
 t.after(() => earlier.close())
 const table = await earlier.command('table.save', { label: 'Synthetic migration table', seats: 4, x: 25, y: 40 })
 const archive = await earlier.api('/api/backup')
 assert.ok(!archive[0].tables.some(table => table.name === 'agent_door_access_revocations'))
 for (const file of [grantMigration, denialMigration]) {
  const sql = await readFile(new URL('../../migrations/core/' + file, import.meta.url), 'utf8')
  await earlier.db.batch([...unstable_splitSqlQuery(sql).map(sql => earlier.db.prepare(sql)),
   earlier.db.prepare('INSERT INTO d1_migrations (name, applied_at) VALUES (?, CURRENT_TIMESTAMP)').bind(file)])
 }
 assert.ok((await earlier.api('/api/state')).state.tables.some(row => row.id === table.id))

 await f.pairVenue(earlier, autonomousPolicy())
 const token = await f.token({ jti: f.claims.token_id, exp: f.claims.token_exp })
 await allowed(earlier, token)
 assert.equal((await f.retire(earlier, await f.sign(retirementType, f.claims))).status, 200)
 await denied(earlier, token)
 const denial = await earlier.db.prepare('SELECT * FROM agent_door_access_revocations').first()

 const recovered = await installation({ ...f.options, migrationHistory: {} })
 t.after(() => recovered.close())
 await recovered.db.prepare('INSERT INTO agent_door_access_revocations VALUES (?,?,?,?,?,?)')
  .bind(denial.issuer, denial.origin, denial.business, denial.installation_id, denial.token_id, denial.token_exp).run()
 // Recovery cannot discard the retained denial to make an older archive fit.
 await recovered.api('/api/restore', { archive, confirm: 'RESTORE' }, { status: 409 })
 assert.deepEqual(await recovered.db.prepare('SELECT * FROM agent_door_access_revocations').first(), denial)
 assert.ok(!(await recovered.api('/api/state')).state.tables.some(row => row.id === table.id))

 // With no later denials outstanding, the same archive bridges into the new schema.
 const empty = await installation({ ...f.options, migrationHistory: {} })
 t.after(() => empty.close())
 await empty.api('/api/restore', { archive, confirm: 'RESTORE' })
 assert.ok((await empty.api('/api/state')).state.tables.some(row => row.id === table.id))
 assert.equal((await empty.db.prepare('SELECT count(*) AS n FROM agent_door_access_revocations').first()).n, 0)
 assert.equal(earlier.messages.length + recovered.messages.length + empty.messages.length, 0)
 console.log('Placemat applies the additive door migrations and keeps known denials safe during older recovery')
}
