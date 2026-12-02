export const staffSourceOptions = [
  ['phone', 'Phone caller'],
  ['concierge', 'Hotel concierge'],
  ['offline', 'Offline inquiry'],
  ['google', 'Google referral'],
  ['instagram', 'Instagram referral'],
];

const names = new Map([
  ['online', 'Website'], ['phone', 'Phone'], ['google', 'Google'], ['instagram', 'Instagram'], ['facebook', 'Facebook'],
  ['concierge', 'Hotel concierge'], ['offline', 'Offline inquiry'], ['opentable', 'OpenTable'], ['sevenrooms', 'SevenRooms'], ['walk-in', 'Walk-in'], ['waitlist', 'Waitlist'],
]);

export const bookingSource = booking => booking.attribution?.door === 'social-link'
  ? booking.attribution.channel : booking.staffIntake?.source ?? booking.source;
export const sourceName = source => names.get(source) ?? source;

export function sourceLabel(booking) {
  const name = sourceName(bookingSource(booking));
  if (booking.attribution?.door === 'social-link') return `${name} · ${booking.attribution.campaign}`;
  if (booking.staffIntake) return `${name} · ${booking.staffIntake.contactPreference} contact preference`;
  if (booking.attribution?.door === 'widget') return `${name} · website widget on ${booking.attribution.origin}`;
  if (booking.attribution?.door === 'booking-page') return `${name} · booking page`;
  return name;
}
