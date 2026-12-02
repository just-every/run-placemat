import {agentResponse,businessSettingsResponse} from '../../src/agent-door/http'
import {runFeedbackSurveys} from '../../src/placemat/feedback-mail'
import {runReportSchedules} from '../../src/placemat/scheduled-reports'
import { placematResponse } from '../../src/placemat/http'
import { unframeable } from '../../src/placemat/embed'
import { authResponse } from '../../src/auth.server'
import { withFirstRun } from '@runeditrun/rer/modules/first-run'
import { applyFirstRun } from '../../src/placemat/first-run'
import firstRun from '../../src/first-run.json'
// Mirrors src/server.ts: every response passes the BOOK-002 frame guard.
export default withFirstRun({async scheduled(event:ScheduledController,env:any){await Promise.all([runReportSchedules(env,new Date(event.scheduledTime)),runFeedbackSurveys(env,new Date(event.scheduledTime))])},async fetch(request:Request,env:any,ctx:ExecutionContext){return unframeable(request,await agentResponse(request,env)??await businessSettingsResponse(request,env)??await authResponse(request,env)??await placematResponse(request,env,work=>ctx.waitUntil(work))??new Response('Not found',{status:404}))}},{content:Reflect.get(firstRun,'content'),apply:applyFirstRun})
