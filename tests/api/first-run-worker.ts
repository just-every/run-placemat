import { withFirstRun, type FirstRunContent } from '@runeditrun/rer/modules/first-run'
import type { Bindings } from '../../src/auth.server'
import { applyFirstRun } from '../../src/placemat/first-run'
import api from './worker'

const start = (content: FirstRunContent) => withFirstRun(api, { content, apply: applyFirstRun })
let worker: ReturnType<typeof start> | undefined
export default {
 async fetch(request: Request, env: Bindings & { COMPANY: FirstRunContent }, execution: ExecutionContext) {
  worker ??= start(env.COMPANY)
  return worker.fetch(request, env, execution)
 },
}
