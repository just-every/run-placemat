import {runBrowserJourneys} from './browser-journeys.mjs'
import {resyMoveInJourney} from './resy-move-in-ui.mjs'
import {openTableGuestExportJourney} from './move-in-ui.mjs'
import {openTableReservationMigrationJourney} from './opentable-ui.mjs'

await runBrowserJourneys(resyMoveInJourney,openTableGuestExportJourney,openTableReservationMigrationJourney)
