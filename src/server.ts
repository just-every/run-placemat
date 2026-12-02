import {runFeedbackSurveys} from './placemat/feedback-mail'
import {agentResponse, businessSettingsResponse} from './agent-door/http'
import {runReportSchedules} from './placemat/scheduled-reports'
import { withDemo } from './modules/demo/index.mjs'
import { rejectedResponse } from './base/rejected-response'
import start from '@tanstack/react-start/server-entry'
import { Hono } from 'hono'
import { dispatch } from './base/dispatch'
import { staticAssetResponse } from './base/static-assets'
import { deploymentHealth } from './base/deployment-health'
import { lobbyResponse } from './base/lobby'
import { setupStateResponse } from './base/setup-state'
import { authResponse, runtimeBindings, type Bindings } from './auth.server'
import { identity } from './identity'
import { placematResponse } from './placemat/http'
import { unframeable } from './placemat/embed'
import { seedDemo } from './demo'
import { withFirstRun } from '@runeditrun/rer/modules/first-run'
import { applyFirstRun } from './placemat/first-run'
import firstRun from './first-run.json'

const api = new Hono<{ Bindings: Bindings }>()
api.get('/health', (context) => context.json({ status: 'ok', ...deploymentHealth(context.env) }))

// Start documents keep their own cache policy and add no-transform, so no proxy
// rewrites the HTML React hydrates (Cloudflare's email address obfuscation
// honours it; src/base/hydration/README.md).
function noTransform(response: Response): Response {
  const headers = new Headers(response.headers), policy = headers.get('cache-control')
  headers.set('cache-control', policy ? `${policy}, no-transform` : 'no-transform')
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

// The venue an installing agent gave rer setup (src/first-run.json) is applied once before serving.
export default withDemo<Bindings, ExportedHandler<Bindings>>(withFirstRun<Bindings, ExportedHandler<Bindings>>({
  async scheduled(_event, env, execution) {
    execution.waitUntil(Promise.all([runReportSchedules(runtimeBindings(env),new Date(_event.scheduledTime)),runFeedbackSurveys(runtimeBindings(env),new Date(_event.scheduledTime))]))
  },
  async fetch(request, env, execution) {
    return unframeable(request, await respond(request, env, execution))
  },
} satisfies ExportedHandler<Bindings>, { content: Reflect.get(firstRun, 'content'), apply: applyFirstRun }), { seed: seedDemo })

// BOOK-002: only the allowlisted /book?embed=1 widget may be framed; unframeable() guards every other response.
async function respond(request: Request, env: Bindings, execution: ExecutionContext): Promise<Response> {
  const asset = await staticAssetResponse(request, env)
  if (asset) return asset
  const bindings = runtimeBindings(env)
  const door = await agentResponse(request, bindings)
  if (door) return door
  const business = await businessSettingsResponse(request, bindings)
  if (business) return business
  const auth = await authResponse(request, env)
  if (auth) return auth
  const product = await placematResponse(request, runtimeBindings(env), work => execution.waitUntil(work))
  if (product) return product
  // The installed variant: the Lobby at / and the public claim state it reads.
  // Local dev serves the saved origin's data at its own port (RER_DEV_ORIGIN).
  const state = await setupStateResponse(request, runtimeBindings(env))
  if (state) return state
  const lobby = await lobbyResponse(request, runtimeBindings(env), identity)
  if (lobby) return lobby
  return rejectedResponse(request, await dispatch(request, () => api.fetch(request, env, execution), async () => noTransform(await start.fetch(request))))
}
