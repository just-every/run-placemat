const channels = [['instagram', 'Instagram'], ['facebook', 'Facebook']];
export const socialChannelLabel = channel => channels.find(([value]) => value === channel)?.[1] ?? channel;

export function socialBookingSettings(state, {esc, form, field, select}, open) {
  const links = [...(state.socialBookingLinks ?? [])].reverse();
  const create = form('social-link.create',
    select('Social channel', 'channel', channels, 'instagram') +
    field('Campaign', 'campaign', 'text', '', 'required maxlength="80"'),
    'Create booking link');
  return `<details id="social-booking-settings"${open ? ' open' : ''}><summary>Instagram and Facebook booking links</summary>
    <p class="help">Copy a link to your Instagram profile links or your Facebook Page website field. Use a campaign name you can recognize in the reservation book. Revoking a link releases its unconfirmed holds. Confirmed reservations stay in the book.</p>
    ${create}
    ${links.map(link => {
      const url = new URL('/book', location.origin);
      url.searchParams.set('social', link.id);
      return `<article class="card"><h3>${esc(socialChannelLabel(link.channel))} · ${esc(link.campaign)}</h3>
        ${link.revokedAt ? '<p>Revoked. Update the link on your social profile.</p>' :
          field('Booking link', 'bookingLink', 'url', url.href, 'readonly') +
          form('social-link.revoke', `<input type="hidden" name="id" value="${esc(link.id)}">`, 'Revoke link')}
      </article>`;
    }).join('')}
  </details>`;
}
