import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { operatorInstaller, developmentTarget, previewTarget } from '@runeditrun/rer/operator-installer';
import { selectLocalState } from '@runeditrun/rer/local/state';
import { commandAdapter as createCommandAdapter } from '@runeditrun/rer/adapter';
import { ownerDeploy } from '@runeditrun/rer/deploy';
import { localPortability } from '@runeditrun/rer/portability';
import * as model from './ui/seed.mjs';

export { selectLocalState };
const lifecycle = operatorInstaller({
 database: 'foundation', features: model.features,
 async prepare({ root, input, store }) {
  // export and import run prepare without answers; the saved branding stays.
  if (input.APP_NAME === undefined && input.PRIMARY_COLOR === undefined) return;
  await store.step('Saving application branding');
  const branding = JSON.parse(await readFile(join(root, 'src/branding.json'), 'utf8'));
  await writeFile(join(root, 'src/branding.json'), JSON.stringify({ ...branding, name: input.APP_NAME, primaryColor: input.PRIMARY_COLOR }, null, 2) + '\n');
  const firstRunPath = join(root, 'src/first-run.json');
  const firstRun = JSON.parse(await readFile(firstRunPath, 'utf8'));
  const offers = firstRun.content?.offers;
  // RER writes complete offer objects. Placemat only uses the public names.
  if (Array.isArray(offers) && offers.some(offer => Object.keys(offer).some(key => key !== 'name'))) {
   firstRun.content.offers = offers.map(({ name }) => ({ name }));
   await writeFile(firstRunPath, JSON.stringify(firstRun, null, 2) + '\n');
  }
 },
});
export const adapter = lifecycle;
export const { install } = lifecycle;
export const commandAdapter = createCommandAdapter(lifecycle, {
 dev: developmentTarget, preview: previewTarget, verify: ['pnpm', ['run', 'verify:app']], deploy: ownerDeploy('deploy.json', lifecycle),
 portability: localPortability({ database: 'foundation', policyModule: 'src/placemat/archive-policy.mjs', transient: ['local runtime caches and logs'] }),
 mailOffSignIn: 'rer signin',
 setup: { manifestFile: 'rer-setup.json' }, browserModule: 'scripts/installer/ui/seed.mjs',
 // The run site (rer build --site, rer deploy --site, RER_SITE): the approved
 // landing, /run and the docs from docs/*.md, written to an ignored folder;
 // its domain is in deploy-site.json.
 site: { entry: 'src/site/pages.ts', output: 'dist/site', declaration: 'deploy-site.json' },
 // Local dev identity: the local-only Worker entry, the build output rer build
 // scans for the dev layer.
 devIdentity: { entry: 'src/server.dev.ts', output: ['dist'] },
 localOnlyKeys: ['RER_DEV_ORIGIN', 'RER_DEV_IDENTITY'],
 product: model.product.name, input: { names: { email: 'OWNER_EMAIL', name: 'displayName' }, async defaults(root) { const branding = JSON.parse(await readFile(join(root, 'src/branding.json'), 'utf8')); return { APP_NAME: branding.name, PRIMARY_COLOR: branding.primaryColor }; } },
});
