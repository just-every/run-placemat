import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { OWNER_SIGNIN_PATH, ownerSigninDigest } from '../../src/modules/operator-auth/owner-signin-grant.mjs'

export async function checkOwnerAccess(h, pairing) {
 const { signer, origin, person, now } = pairing.context
 const { id } = (await h.api('/api/state')).actor
 const post = (path, body, token) => h.request(path, {
  method: 'POST', body, as: '', headers: token ? { authorization: 'Bearer ' + token } : {},
 })
 assert.equal((await post('/auth/owner-claim', {})).status, 409)
 const path = '/api/rer/owner-claim-status'
 const iat = now / 1000
 const claims = { v: 1, iss: signer.issuer, aud: origin, installationId: signer.installationId,
  email: person.email, jti: randomUUID(), iat, exp: iat + 300, action: 'owner-claim-status' }
 const grant = changes => pairing.sign('rer-import-grant+jwt', { ...claims, ...changes })
 assert.equal((await post(path, {})).status, 401)
 for (const changes of [{ aud: 'https://other.example.test' }, { installationId: 'another-installation' },
  { email: 'another@example.test' }, { action: 'import' }, { iat: iat - 60, exp: iat }]) {
  const refused = await post(path, {}, await grant(changes))
  assert.equal(refused.status, 403)
  assert.deepEqual(Object.keys(await refused.json()), ['error'])
 }
 const response = await post(path, {}, await grant())
 assert.equal(response.status, 200)
 assert.equal(response.headers.get('rer-owner-claim-door'), 'base')
 assert.equal(response.headers.has('set-cookie'), false)
 const result = await response.json()
 assert.deepEqual(result.owner, { id, role: 'owner', status: 'active' })
 assert.deepEqual([result.challenge, result.installationId, result.appOrigin, result.email, result.importDoor.enabled],
  [claims.jti, signer.installationId, origin, person.email, false])

 // As in rer signin, only the digest of the one-time Open link goes into D1.
 const token = randomBytes(32).toString('base64url')
 await h.db.prepare(`INSERT INTO oa_owner_signins(id,token_hash,operator_id,operator_version,created_at,expires_at)
  SELECT ?,?,id,version,?,? FROM oa_operators WHERE id=? AND role='owner' AND status='active'`)
  .bind(randomUUID(), await ownerSigninDigest(token), now, now + 240000, id).run()
 const preview = await h.request(OWNER_SIGNIN_PATH + '?token=' + token, { as: '' })
 assert.equal(preview.status, 200)
 assert.equal(preview.headers.has('set-cookie'), false)
 const opened = await post(OWNER_SIGNIN_PATH, { token })
 assert.equal(opened.status, 303)
 const as = opened.headers.getSetCookie().map(value => value.split(';')[0]).join('; ')
 assert.ok(as)
 const { operator } = await h.api('/auth/session', undefined, { as })
 assert.deepEqual([operator.id, operator.role, operator.email], [id, 'owner', person.email])
 const replay = await post(OWNER_SIGNIN_PATH, { token })
 assert.equal(replay.status, 400)
 assert.equal(replay.headers.has('set-cookie'), false)
 console.log('Active owner answered the signed challenge with setup retired. Native Open succeeded once and refused replay.')
}
