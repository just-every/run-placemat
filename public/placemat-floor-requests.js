// Keep a retry tied to this form only. A newly rendered form (even for two
// parties with identical names and covers) starts a separate action.
const actions = new Set(['booking.phone','booking.walkin','booking.stage','waitlist.add','waitlist.party','waitlist.seat']);
const uncertain = new WeakMap();
export const unconfirmedFloorAction = form => uncertain.has(form);

export function prepareFloorAction(form, command, payload, version) {
  if (!actions.has(command)) return false;
  if (['booking.stage','waitlist.party','waitlist.seat'].includes(command)) payload.version = version;
  payload.requestId = form.dataset.requestId ||= crypto.randomUUID();
  const previous = uncertain.get(form);
  if (!previous) return false;
  if (previous.changed) throw new Error('The last save is unconfirmed. Refresh and check the floor before entering changes.');
  if (previous.review) payload.pacingReview = previous.review;
  // A new preview could reject the table taken by our own successful write.
  // The command still checks its saved receipt, live fit and any pacing review.
  return true;
}

export async function saveFloorAction(form, payload, send) {
  try {
    return await send();
  } catch (error) {
    if (!form.dataset.requestId || error.status < 500) throw error;
    if (!uncertain.has(form)) {
      const previous = {review:payload.pacingReview, changed:false};
      uncertain.set(form, previous);
      form.addEventListener('input', () => { previous.changed = true; }, {once:true});
    }
    throw new Error('No confirmation received. Retry this form unchanged, or refresh and check the floor before entering another party.');
  }
}
