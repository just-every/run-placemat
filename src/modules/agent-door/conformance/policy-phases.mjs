import { isDeepStrictEqual } from 'node:util';
import { autonomousPolicy } from './crypto.mjs';
import { errorCode } from './protocol.mjs';
import { nativeStepHook } from './step-hooks.mjs';
import { visitReferences } from './surface.mjs';

export async function unsetPolicy(c, initial = false) {
 const listed = await c.mcp('tools/list');
 c.add(`BASE-AGENT-007.2.${initial ? 'initial' : 'removed'}.list`, isDeepStrictEqual(listed.result?.tools, []), 'An unanswered door must list no tools.');
 if (initial) {
  const inventory = await c.personJson('/agents/api/agents');
  const sponsor = inventory.agents?.find(agent => agent.id === c.agentId)?.sponsor;
  c.add('BASE-AGENT-004.6.sponsor', typeof sponsor?.id === 'string' && sponsor.id.length > 0, 'The native person agents inventory must identify the authenticated agent sponsor.');
  if (!sponsor?.id) throw new Error('Cannot resolve native sponsor ID from the person agents door');
  c.sponsor.id = sponsor.id;
  await c.prepare('initial');
 }
 for (const step of c.surface.journey) {
  // No prior result exists here; unresolved references cannot identify native
  // records. Resolvable calls still retain their computed classification.
  const answer = await c.stepTool(step, c.args(step, new Map(), { unresolved: true }));
  c.add(`BASE-AGENT-007.2.${initial ? 'initial' : 'removed'}.${step.id}`, errorCode(answer) === 'policy_unset', `${step.tool} must refuse with policy_unset before setup.`);
 }
}
export async function removalPhase(c) {
 await c.adopt(autonomousPolicy());
 await c.prepare('removed');
 const before = await c.witness();
 await c.adopt(null);
 await unsetPolicy(c);
 await c.adopt(autonomousPolicy());
 c.add('BASE-AGENT-007.2.unset-no-effect', isDeepStrictEqual(before, await c.witness()), 'Calls under the removed policy changed native state.');
}

async function refreshBlockedRetryArgs(c, step, args, outputs) {
 const references = new Set();
 visitReferences(step.args, ref => { if ('$from' in ref) references.add(ref.$from); });
 const inspections = c.surface.journey.filter(prior => references.has(prior.id) &&
  c.surface.tools.some(tool => tool.name === prior.tool && tool.readOnly));
 if (!inspections.length) return args;

 // A read can bind its result to the last policy revision. Reinspect the
 // same subject under the restored policy, using the original write outputs.
 const refreshed = new Map(outputs);
 for (const prior of inspections) {
  const readArgs = c.args(prior, outputs);
  const result = await c.stepTool(prior, readArgs, await c.proof(prior.tool, readArgs, undefined, prior.client));
  if (result.result?.isError || result.result?.structuredContent === undefined) throw new Error(`Could not refresh ${prior.id} for ${step.id} (${errorCode(result) ?? result.status})`);
  refreshed.set(prior.id, result.result.structuredContent);
 }
 const retry = c.resolve(step.args, refreshed);
 if (Object.hasOwn(args, 'idempotency_key')) retry.idempotency_key = args.idempotency_key;
 return retry;
}

export async function blockedPhases(c) {
 const nonstandard = [...new Set(c.surface.tools.flatMap(tool => tool.classes))].filter(cls => cls !== 'standard');
 for (const cls of nonstandard) {
  await c.adopt(autonomousPolicy());
  await c.prepare(`blocked:${cls}`);
  const outputs = new Map();
  for (const step of c.surface.journey) {
   let args = c.args(step, outputs);
   await nativeStepHook(c, 'beforeStep', `blocked:${cls}`, step, args, outputs);
   if (step.expect.some(item => item.class === cls)) {
    const policy = autonomousPolicy(); policy.rules.push({ id: `block-${cls}`, class: cls, do: 'blocked' });
    await c.adopt(policy);
    const before = await c.witness(), refused = await c.stepTool(step, args), after = await c.witness();
    c.add(`BASE-AGENT-007.1.blocked.${cls}.${step.id}`, errorCode(refused) === 'policy_blocked' && refused.decision?.disposition === 'blocked' && refused.decision.revision === c.revision && refused.decision.classes.some(item => item.class === cls && item.do === 'blocked'), `${step.tool} must be blocked by ${cls}.`);
    c.add(`BASE-AGENT-007.1.blocked-no-effect.${cls}.${step.id}`, isDeepStrictEqual(before, after), `${step.tool} changed native state while ${cls} was blocked.`);
    await c.adopt(autonomousPolicy());
    args = await refreshBlockedRetryArgs(c, step, args, outputs);
   }
   const completed = await c.stepTool(step, args, await c.proof(step.tool, args, undefined, step.client));
   if (completed.result?.isError || completed.result?.structuredContent === undefined) throw new Error(`Could not prepare ${step.id} for the ${cls} blocked variant (${errorCode(completed) ?? completed.status})`);
   outputs.set(step.id, completed.result.structuredContent);
   await nativeStepHook(c, 'afterStep', `blocked:${cls}`, step, args, outputs, completed.result.structuredContent);
  }
 }
}
export async function pausePhase(c) {
 await c.adopt(autonomousPolicy());
 await c.prepare('paused');
 const before = await c.witness();
 await c.adopt(autonomousPolicy(), { paused: true });
 for (const tool of c.surface.tools) {
  const step = c.surface.journey.find(item => item.tool === tool.name);
  const paused = await c.stepTool(step, c.args(step, new Map(), { unresolved: true }));
  c.add(`BASE-AGENT-011.6.pause.${tool.name}`, errorCode(paused) === 'agents_paused', `${tool.name} ran while Business Pause was set.`);
 }
 const state = await c.personJson('/agents/api/state');
 c.add('BASE-AGENT-011.6.person', state.paused?.business === true, 'The signed-in person must still read paused state.');
 await c.adopt(autonomousPolicy());
 c.add('BASE-AGENT-011.6.resume', isDeepStrictEqual(before, await c.witness()), 'Pause calls changed native state, or resume did not restore access.');
}

export async function consentRevocationPhase(c) {
 await c.adopt(autonomousPolicy());
 await c.prepare('consent');
 const before = await c.witness();
 await c.adopt(autonomousPolicy(), { revoked: { agents: [], consents: [c.consent] } });
 const step = c.surface.journey[0];
 const refused = await c.tool(step.tool, c.args(step, new Map(), { unresolved: true }));
 c.add('BASE-AGENT-004.consent-revoked', refused.status === 401, 'A revoked originating consent must refuse the next authenticated call.');
 await c.adopt(autonomousPolicy());
 c.add('BASE-AGENT-004.consent-no-effect', isDeepStrictEqual(before, await c.witness()), 'A call under revoked consent changed native state.');
}
