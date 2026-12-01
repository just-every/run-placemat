const usd = new Intl.NumberFormat('en-US', {style:'currency',currency:'USD'});
export const checkMoney = cents => cents === null || cents === undefined ? 'not recorded' : usd.format(cents / 100);

function renderSplit(split,visit,{esc,form,field,select,guest,open}) {
  const items = split.entries.filter(entry => entry.kind === 'item');
  const itemName = id => items.find(item => item.id === id)?.name || '';
  const hidden = (key,value) => `<input type="hidden" name="${key}" value="${esc(value??'')}">`;
  const splitField = hidden('splitId',split.id);
  const amount = (label,maxCents=100_000_000) => field(label,'amount','number','',`required min="0.01" max="${(maxCents/100).toFixed(2)}" step="0.01" inputmode="decimal"`);
  const rows = split.entries.map(entry => {
    const label = entry.kind === 'refund' ? `Refund · ${itemName(entry.itemId)} · ${entry.id}`
      : [entry.kind === 'item' ? entry.category : entry.kind === 'tip' ? 'Tip' : 'Discount',entry.name].filter(Boolean).join(' · ');
    const cents = ['discount','refund'].includes(entry.kind) ? -entry.amountCents : entry.amountCents;
    return `<li>${esc(label)} · ${checkMoney(cents)}</li>`;
  }).join('');
  const matchChoices = [['','Unmatched'],[visit.bookingGuestId,guest(visit.bookingGuestId)?.name || 'Reservation guest']];
  if (split.guestId && split.guestId !== visit.bookingGuestId) matchChoices.push([split.guestId,'Keep current payer']);
  const receiptBalance = split.subtotalCents - split.discountCents - split.refundCents;
  const refundItems = items.map(item => {
    const refunded = split.entries.filter(entry => entry.kind === 'refund' && entry.itemId === item.id)
      .reduce((sum,entry) => sum + entry.amountCents,0);
    return {item,remaining:Math.min(item.amountCents-refunded,receiptBalance)};
  }).filter(({remaining}) => remaining > 0);
  const refund = refundItems.length ? form('check.entry',splitField+hidden('kind','refund')+
    select('Refunded item','itemId',[['','Choose an item'],...refundItems.map(({item,remaining}) => [item.id,`${item.name} · ${checkMoney(remaining)} remaining`])])+
    field('Refund reference','entryId','text','','required maxlength="120"')+
    amount('Refund amount (USD)',Math.max(...refundItems.map(({remaining}) => remaining))),'Record item refund') : '';
  return `<details class="card" data-check-detail="${esc(split.id)}"${open.has(split.id)?' open':''}>
    <summary>${esc(split.checkReference)} · Split ${esc(split.splitReference)} · ${split.guestId?'Matched payer':'Unmatched'}${rows?' · '+checkMoney(split.netCents):''}</summary>
    ${rows?`<ul>${rows}</ul><p>Items ${checkMoney(split.subtotalCents)} · Discounts ${checkMoney(split.discountCents)} · Tips ${checkMoney(split.tipCents)} · Refunds ${checkMoney(split.refundCents)}</p>`:'<p>Add the first item from this split.</p>'}
    ${form('check.entry',splitField+hidden('entryId',crypto.randomUUID())+
      select('Line type','kind',[['item','Item'],['discount','Discount'],['tip','Tip']],'item')+
      field('Line description','name','text','','required maxlength="120"')+field('Category (items only)','category','text','','maxlength="80"')+
      amount('Line amount (USD)'),'Add line')}
    ${refund}
    ${form('check.match',splitField+hidden('expectedGuestId',split.guestId)+
      select('Payer match','guestId',matchChoices,split.guestId??'',''),'Save payer match')}
  </details>`;
}

export function renderCheckHistory(history,helpers) {
  const {esc,form,field,select,guest,time,profileId,open} = helpers;
  if (!history.visits.length) return '<p>Check history appears after a visit is seated.</p>';
  return `<p>Lifetime net spend <strong>${checkMoney(history.lifetimeNetCents)}</strong>${history.averageVisitNetCents===null?'':` · Average per recorded visit <strong>${checkMoney(history.averageVisitNetCents)}</strong>`}</p>`+
    history.visits.map(visit => {
      const reserveGuest = visit.bookingGuestId === profileId;
      const create = reserveGuest ? `<details><summary>Add a check split</summary><p class="help">Enter a unique receipt reference from your POS. If receipt numbers repeat, include the date or register. Use the same reference for all splits on that receipt.</p>
        ${form('check.split',`<input type="hidden" name="bookingId" value="${esc(visit.bookingId)}">`+
          field('Receipt reference','checkReference','text','','required maxlength="120"')+
          field('Split reference','splitReference','text','','required maxlength="120"')+
          select('Payer','guestId',[['','Unmatched'],[profileId,guest(profileId)?.name || 'Reservation guest']],'',''),'Add check split')}</details>` : '';
      return `<details class="card" data-check-detail="${esc(visit.bookingId)}"${open.has(visit.bookingId)?' open':''}>
        <summary>${esc(time(visit.startAt))} · ${esc(visit.serviceName||'Visit')} · ${visit.partySize} guests</summary>
        <p>Net visit spend <strong>${checkMoney(visit.netCents)}</strong></p>
        ${visit.splits.map(split => renderSplit(split,visit,helpers)).join('')}${create}
      </details>`;
    }).join('');
}

export function parseCheckAmount(values) {
  if (!/^(?:\d+|\d*\.\d{1,2})$/.test(values.amount)) throw new Error('Enter a dollar amount with up to two decimal places.');
  values.amountCents = Math.round(Number(values.amount) * 100);
  delete values.amount;
}
