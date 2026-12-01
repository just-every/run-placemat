import { RESY } from './resy'

export const TABLEIN = {
  namespace: 'tablein-documented-csv',
  mappingVersion: 'tablein-guests-history-v1',
  artifact: 'tablein-guests.csv',
}
export const OPENTABLE = {
  namespace: 'opentable-guest-export',
  mappingVersion: 'opentable-guests-v1',
  artifact: 'opentable-guest-export.csv',
}
export const guestImportFormats = [TABLEIN, RESY, OPENTABLE]
