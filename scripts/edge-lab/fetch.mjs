// Research only: not used by the site. See /mnt/project-files/edge-team/FINDINGS.md.
// Pulls NHL EDGE team endpoints for every team and season into a folder (research, not used by the site).
//   NODE_USE_ENV_PROXY=1 node scripts/edge-lab/fetch.mjs <outDir> [--seasons 20212022,...]
import { mkdir, writeFile, access } from 'node:fs/promises';
import { join } from 'node:path';
const out = process.argv[2] ?? 'edge-data';
const si = process.argv.indexOf('--seasons');
const seasons = si > 0 ? process.argv[si + 1].split(',') : ['20212022', '20222023', '20232024', '20242025', '20252026', '20262027'];
const ENDPOINTS = ['team-detail', 'team-zone-time-details', 'team-shot-location-detail', 'team-shot-speed-detail', 'team-skating-speed-detail', 'team-skating-distance-detail'];
const B = 'https://api-web.nhle.com/v1';
const get = async (u, tries = 5) => {
  for (let i = 0; i < tries; i++) {
    const r = await fetch(u, { headers: { 'user-agent': 'Mozilla/5.0' } });
    if (r.status === 429) { await new Promise((s) => setTimeout(s, 1500 * (i + 1))); continue; }
    if (!r.ok) return { error: r.status };
    return r.json();
  }
  return { error: 429 };
};
// Team ids: probe the detail endpoint for every plausible id and keep the ones that answer.
await mkdir(out, { recursive: true });
const ids = new Map();
for (let id = 1; id <= 70; id++) {
  const d = await get(`${B}/edge/team-detail/${id}/now`);
  if (d?.team?.abbrev) ids.set(d.team.abbrev, id);
  await new Promise((s) => setTimeout(s, 120));
}
await writeFile(join(out, 'teams.json'), JSON.stringify([...ids]));
console.error('teams:', ids.size);
for (const season of seasons) for (const [abbrev, id] of ids) for (const ep of ENDPOINTS) {
  const f = join(out, `${season}_${abbrev}_${ep}.json`);
  try { await access(f); continue; } catch {}
  const d = await get(`${B}/edge/${ep}/${id}/${season}/2`);
  await writeFile(f, JSON.stringify(d));
  await new Promise((s) => setTimeout(s, 150));
}
console.error('done');
