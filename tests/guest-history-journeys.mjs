import {runBrowserJourneys} from './browser-journeys.mjs'
import {guestReviewJourney} from './guest-review-ui.mjs'
import {guestSegmentsJourney} from './guest-segments-ui.mjs'
import {returnOfferJourney} from './return-offers-ui.mjs'

import {checkMatchesJourney} from './check-matches-ui.mjs'

await runBrowserJourneys(guestReviewJourney,guestSegmentsJourney,returnOfferJourney,checkMatchesJourney)
