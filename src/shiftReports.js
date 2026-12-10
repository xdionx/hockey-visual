// Fallback for the NHL shift API: the official HTML shift reports (TH = home team, TV = visitors) carry the same shifts.
// Checked row for row against shiftcharts on 8 games (6,000+ shifts, no differences). Pure parsing, browser-safe.

const HEAD = /class="playerHeading[^"]*"[^>]*>\s*(\d+)\s+([^<]+)<\/td>/g;
const ROW = /<tr class="[^"]*(?:odd|even)Color">\s*((?:<td[^>]*>[\s\S]*?<\/td>\s*){6})<\/tr>/g;
const CELL = /<td[^>]*>([\s\S]*?)<\/td>/g;
const TIME = /^\d+:\d\d$/;

/** One team's report -> Map(sweater number -> [{ period, startTime, endTime }]) with elapsed-in-period times. */
export function parseShiftReport(html) {
  const out = new Map();
  const heads = [...String(html ?? '').matchAll(HEAD)].map((m) => ({ at: m.index, num: Number(m[1]) }));
  heads.forEach((h, i) => {
    const seg = html.slice(h.at, heads[i + 1]?.at ?? html.length);
    for (const r of seg.matchAll(ROW)) {
      const cells = [...r[1].matchAll(CELL)].map((c) => c[1].replace(/<[^>]+>|&nbsp;/g, '').trim());
      if (cells.length < 4 || !cells[2].includes('/') || !cells[3].includes('/')) continue; // summary rows have no elapsed / game clock
      const period = cells[1].toUpperCase() === 'OT' ? 4 : /^\d+$/.test(cells[1]) ? Number(cells[1]) : null;
      const startTime = cells[2].split('/')[0].trim();
      const endTime = cells[3].split('/')[0].trim();
      if (!period || !TIME.test(startTime) || !TIME.test(endTime)) continue;
      const list = out.get(h.num) ?? [];
      list.push({ period, startTime, endTime });
      out.set(h.num, list);
    }
  });
  return out;
}

/**
 * Shiftcharts-shaped rows ({ data: [...] }, typeCode 517) from the two reports. `box` is the NHL box score
 * (awayTeam / homeTeam ids, playerByGameStats with sweaterNumber) to turn sweater numbers into player ids.
 * Returns { data: [] } when nothing matched.
 */
export function shiftsFromReports(box, homeHtml, awayHtml) {
  const data = [];
  for (const [side, html] of [['homeTeam', homeHtml], ['awayTeam', awayHtml]]) {
    const teamId = box?.[side]?.id;
    const stats = box?.playerByGameStats?.[side] ?? {};
    const roster = new Map([...(stats.forwards ?? []), ...(stats.defense ?? []), ...(stats.goalies ?? [])].map((p) => [p.sweaterNumber, p.playerId]));
    for (const [num, shifts] of parseShiftReport(html)) {
      const playerId = roster.get(num);
      if (playerId == null) continue;
      for (const s of shifts) data.push({ playerId, teamId, period: s.period, startTime: s.startTime, endTime: s.endTime, typeCode: 517 });
    }
  }
  return { data };
}
