import { readFileSync } from 'node:fs'
import { cloudflare } from '@cloudflare/vite-plugin'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { demoSockets } from './src/modules/demo/vite.mjs'
import { archiveOutputGuard } from '@runeditrun/rer/archive-output'
import { parseBookingProfile, type BookingProfile } from './src/placemat/booking-profile.ts'

// Only `vite dev` loads the local-only entry and the checkout's dev key; a build
// keeps src/server.ts and never sees either (rer build checks its output).
const local = (name: string) => process.env[name] ? { [name]: process.env[name] } : {}
const profileFile = process.env.PLACEMAT_BOOKING_PROFILE_FILE
const bookingProfile: Record<string, BookingProfile> = profileFile ? { PLACEMAT_BOOKING_PROFILE: parseBookingProfile(JSON.parse(readFileSync(profileFile, 'utf8'))) } : {}
const vars = { ...local('RER_DEV_ORIGIN'), ...bookingProfile }
const serve = { main: './src/server.dev.ts', vars: { ...vars, ...local('RER_DEV_KEY'), ...local('RER_DEV_IDENTITY'), ...local('RER_MODELS_SERVICE'), ...local('RER_MODELS_KEY'), ...local('RER_DEMO'), ...local('RER_DEMO_EXPIRES') } }

// `vite dev` serves only the folders the app is built from (and what they
// import, including the tracked deployment spec used for backup compatibility),
// never the rest of the checkout: not rer's private folders (the dev
// key, installer state), export archives, settings or local data.
const server = { fs: { allow: ['src', 'public', 'node_modules', 'deploy-site.json', 'agent-surface.json', 'management/integration/deployment-spec.json'], deny: ['**/.rer/**', '**/.seed/**', '**/exports/**', '**/*.rer'] } }

export default defineConfig(({ command, isPreview }) => ({ server, plugins: [demoSockets(), cloudflare({ inspectorPort: false, viteEnvironment: { name: 'ssr' }, persistState: { path: process.env.RER_STATE_DIR ?? '.wrangler/state' }, ...(command === 'serve' && !isPreview ? { config: serve } : Object.keys(vars).length ? { config: { vars } } : {}) }), tanstackStart(), react(), archiveOutputGuard()] }))
