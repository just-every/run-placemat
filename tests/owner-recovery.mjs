import assert from 'node:assert/strict'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { accessToken, autonomousPolicy, policyEnvelope, signJws } from '../src/modules/agent-door/conformance/crypto.mjs'
import { checkOwnerAccess } from './api/owner-access.mjs'
import { recoveryWorker } from './recovery-worker.mjs'

const seconds = () => Math.floor(Date.now() / 1000)
const secret = () => randomBytes(32).toString('hex')
const status = '/api/rer/owner-claim-status'
const claimPath = '/auth/owner-claim'

async function post(h, path, body, expected, bearer) {
 const response = await h.request(path, { method: 'POST', body, headers: bearer ? { authorization: 'Bearer ' + bearer } : {} })
 assert.equal(response.status, expected, path + ' returned ' + response.status)
 if (expected >= 400) assert.equal(response.headers.has('set-cookie'), false)
 return response
}

async function tools(h, bearer, expected, id) {
 const response = await post(h, '/mcp', { jsonrpc: '2.0', method: 'tools/list', id: 1 }, expected, bearer)
 const result = await response.json()
 assert.equal(result.id, id)
 if (expected === 200) assert.ok(result.result.tools.some(tool => tool.name === 'placemat.workspace.revision'))
 else {
  assert.equal(result.error.code, -32001)
  assert.equal(result.result, undefined)
 }
}

export async function ownerRecovery(origin) {
 const { privateKey, publicKey } = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
 const issuer = 'https://business.example.test', installationId = randomUUID(), email = 'owner@example.test'
 const business = 'synthetic-venue', keys = { fixture: await crypto.subtle.exportKey('jwk', publicKey) }
 const signer = { issuer, installationId, privateKey, kid: 'fixture' }
 const sign = (type, claims) => signJws(privateKey, signer.kid, type, claims)
 const context = { signer, origin, business, person: { email, sub: randomUUID() }, seq: 0, revision: 0,
  agentId: randomUUID(), consent: randomUUID(), surface: { specialist: 'restaurant service coordinator', tools: [{ scope: 'operations:read' }] } }
 const local = { AUTH_ORIGIN: origin, AUTH_LOCAL: 'true', MAIL_PROVIDER: 'none', OWNER_EMAIL: email }
 const pairing = { RER_OWNER_CLAIM_ISSUER: issuer, RER_OWNER_CLAIM_INSTALLATION_ID: installationId,
  RER_OWNER_CLAIM_PUBLIC_KEYS: JSON.stringify(keys), RER_BUSINESS_TRUST: JSON.stringify({ v: 1, issuer, audience: origin, subject: installationId, email, keys }) }

 await recoveryWorker(origin, async ({ serve, roundTrip }) => {
  async function claim(previous, visit) {
   const bindings = { ...local, ...pairing, SESSION_SECRET: secret() }
   const owner = await serve({ ...bindings, SETUP_TOKEN: secret() }, async h => {
    const iat = seconds()
    const claims = { v: 1, iss: issuer, aud: origin, installationId, email, jti: randomUUID(), iat, exp: iat + 300 }
    await post(h, status, {}, 409, await sign('rer-import-grant+jwt', { ...claims, action: 'owner-claim-status' }))
    await post(h, claimPath, { token: 'invalid' }, 403)
    const token = await sign('rer-owner-claim+jwt', claims)
    const result = await post(h, claimPath, { token, displayName: 'Morgan Field' }, 303)
    const cookie = result.headers.get('set-cookie').split(';')[0]
    const { operator } = await h.api('/auth/session', undefined, { as: cookie })
    assert.equal(operator.email, email)
    assert.ok(operator.id && operator.id !== previous?.id)
    await post(h, claimPath, { token }, 409)
    return { id: operator.id, cookie }
   })
   await serve(bindings, async h => {
    if (previous) assert.equal((await h.request('/auth/session', { as: previous.cookie })).status, 401)
    const api = (path, body, options) => h.api(path, body, { as: owner.cookie, ...options })
    const state = await api('/api/state')
    assert.equal(state.actor.id, owner.id)
    if (previous) {
     assert.ok(state.state.tables.some(table => table.id === previous.table && table.label === 'Terrace'))
    } else {
     const saved = await api('/api/commands', { command: 'table.save', payload: { label: 'Terrace', seats: 4, x: 25, y: 40 } })
     owner.table = saved.result.id
    }
    await checkOwnerAccess({ ...h, api }, { sign, context: { ...context, now: seconds() * 1000 } })
    await post(h, '/api/rer/agent-grants', {}, 404)
    await visit(h, owner)
   })
   return owner
  }

  const installer = 'rerg_' + secret()
  const sponsor = (h, id) => h.db.prepare('SELECT sponsor FROM agent_door_agents WHERE id=?').bind(id).first('sponsor')
  const tokenId = randomUUID()
  let retired, sibling, denial
  const original = await claim(null, async (h, owner) => {
   const iat = seconds(), exp = iat + 900
   const settings = await sign('rer-business-settings+jwt', { v: 1, iss: issuer, aud: origin, sub: installationId, business,
    email, owner_id: context.person.sub, jti: randomUUID(), iat, exp: iat + 300, rev: 1, values: {}, logo: null, team: null })
   await post(h, '/api/rer/business-settings', { settings }, 200)
   const { policy } = await policyEnvelope(context, autonomousPolicy())
   await post(h, '/api/rer/agent-policy', { policy }, 200)
   await h.db.prepare(`INSERT INTO agent_door_installer_grants
    (id,token_hash,request_jti,kid,agent,agent_name,job,scopes,sponsor,issued_at,expires_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?)`).bind(randomUUID(), createHash('sha256').update(installer).digest('hex'), randomUUID(),
    signer.kid, 'installer:synthetic', 'Synthetic installer', 'operations', '["operations:read"]', owner.id, Date.now(), Date.now() + 3600000).run()
   await tools(h, installer, 401, null)
   retired = await accessToken(context, { jti: tokenId, iat, exp })
   sibling = await accessToken(context, { iat, exp })
   await tools(h, retired, 200, 1)
   await tools(h, sibling, 200, 1)
   assert.equal(await sponsor(h, context.agentId), owner.id)
   denial = { issuer, origin, business, installation_id: installationId, token_id: tokenId, token_exp: exp }
   const revocation = await sign('rer-agent-access-revocation+jwt', { iss: issuer, aud: origin, business,
    installation_id: installationId, token_id: tokenId, token_exp: exp, iat, exp: iat + 300 })
   await post(h, '/api/rer/agent-access/revoke', { revocation }, 200)
   await tools(h, retired, 401, null)
   await tools(h, sibling, 200, 1)
   console.log('Signed claim and replay checked. Installer denied. Retiring one bearer left its sibling active.')
  })

  assert.deepEqual(await roundTrip(), [denial])
  await serve({ ...local, SESSION_SECRET: secret() }, async h => {
   await post(h, status, {}, 404)
   const rows = await h.db.prepare('SELECT * FROM agent_door_access_revocations').all()
   assert.deepEqual(rows.results, [denial])
   for (const table of ['agent_door_installer_grants', 'oa_operators', 'oa_sessions']) {
    assert.equal(await h.db.prepare('SELECT COUNT(*) AS n FROM ' + table).first('n'), 0)
   }
   console.log('CLI export and import preserved the exact denial. No owner, session or grant restored before pairing.')
  })
  await claim(original, async (h, owner) => {
   // Refresh the policy lease without changing the revision or replacing either old bearer.
   const { policy } = await policyEnvelope(context, autonomousPolicy(), { seq: 2, revision: 1 })
   await post(h, '/api/rer/agent-policy', { policy }, 200)
   await tools(h, installer, 401, null)
   await tools(h, retired, 401, null)
   await tools(h, sibling, 401, 1)
   const fresh = { ...context, agentId: randomUUID(), consent: randomUUID() }
   await tools(h, await accessToken(fresh), 200, 1)
   assert.equal(await sponsor(h, fresh.agentId), owner.id)
   assert.equal(await sponsor(h, context.agentId), original.id)
   await tools(h, retired, 401, null)
   await tools(h, sibling, 401, 1)
   assert.ok(seconds() < denial.token_exp, 'Both original tokens must still be unexpired')
   assert.deepEqual((await h.db.prepare('SELECT * FROM agent_door_access_revocations').all()).results, [denial])
   console.log('Re-claim retained the venue table and refused the old session. Revoked bearer failed before RPC, sibling failed sponsor admission, fresh consent worked.')
  })
 })
}
