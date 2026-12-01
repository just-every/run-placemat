import {runBrowserJourneys} from './browser-journeys.mjs'
import {phoneBookingJourney} from './phone-bookings-ui.mjs'
import {socialBookingLinksJourney} from './social-booking-links-ui.mjs'
import {venueDiscoveryJourney} from './venue-discovery-ui.mjs'
import {bookingProfileJourney} from './booking-profile-ui.mjs'
import {saltmarshJourney} from './saltmarsh-ui.mjs'

await runBrowserJourneys(phoneBookingJourney,socialBookingLinksJourney,venueDiscoveryJourney,bookingProfileJourney,saltmarshJourney)
