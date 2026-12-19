// Runs one sync. Usage: node sync/src/cli.ts --local | --remote
//
// --local   writes to the local D1 database used by `wrangler dev` (reads .dev.vars)
// --remote  writes to the production D1 database through the REST API
//           (needs CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN with D1 edit permission)
//
// Optional environment: OCM_API_KEY, SYNC_SOURCES, SYNC_OSM_REGIONS, OSM_REGIONS_PER_RUN,
// OVERPASS_URLS, SYNC_WRITE_BUDGET (comma-separated lists).
import { existsSync } from 'node:fs';
import { LocalDb, localD1Path } from '../../shared/d1-local.ts';
import { RestDb } from './d1-rest.ts';
import { runSync } from './index.ts';
import type { Db } from './types.ts';

const DATABASE_NAME = 'caricaqui';

const mode = process.argv[2];
if (mode !== '--local' && mode !== '--remote') {
  console.error('Usage: node sync/src/cli.ts --local | --remote');
  process.exit(2);
}
if (mode === '--local' && existsSync('.dev.vars')) process.loadEnvFile('.dev.vars');

const env = process.env;
const list = (v: string | undefined) => (v ?? '').split(',').map((x) => x.trim()).filter(Boolean);
const int = (v: string | undefined) => (v && /^\d+$/.test(v) ? Number(v) : undefined);

let db: Db;
if (mode === '--local') {
  db = new LocalDb(localD1Path());
} else {
  const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = env;
  if (!account || !token) throw new Error('CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN are required');
  db = await RestDb.connect(account, token, DATABASE_NAME);
}

const result = await runSync(db, {
  ocmApiKey: env.OCM_API_KEY,
  sources: list(env.SYNC_SOURCES),
  osmRegions: list(env.SYNC_OSM_REGIONS),
  osmRegionsPerRun: int(env.OSM_REGIONS_PER_RUN),
  overpassUrls: list(env.OVERPASS_URLS),
  writeBudget: int(env.SYNC_WRITE_BUDGET),
});
console.log(JSON.stringify({ status: result.status, ...result.stats }, null, 2));
if (result.status === 'error') process.exitCode = 1;
