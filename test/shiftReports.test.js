import test from 'node:test';
import assert from 'node:assert/strict';
import { parseShiftReport, shiftsFromReports } from '../src/shiftReports.js';

const row = (n, per, el, gc) => `<tr class="oddColor"><td>${n}</td><td>${per}</td><td>${el}</td><td>${gc}</td><td>00:45</td><td>&nbsp;</td></tr>`;
const html = `<td class="playerHeading + border">9 SMITH, JOHN</td>
${row(1, 1, '0:00 / 20:00', '0:45 / 19:15')}${row(2, 'OT', '1:10 / 3:50', '2:00 / 3:00')}
<tr class="evenColor"><td>TOT</td><td>2</td><td>00:45</td><td>01:30</td><td>00:45</td><td></td></tr>
<td class="playerHeading + border">12 DOE, JANE</td>
${row(1, 2, '5:00 / 15:00', '5:50 / 14:10')}`;

test('shift report parsing keeps elapsed times and skips summary rows', () => {
  const m = parseShiftReport(html);
  assert.deepEqual(m.get(9), [{ period: 1, startTime: '0:00', endTime: '0:45' }, { period: 4, startTime: '1:10', endTime: '2:00' }]);
  assert.equal(m.get(12).length, 1);
});

test('shiftsFromReports maps sweater numbers to player ids and shiftcharts-shaped rows', () => {
  const box = { homeTeam: { id: 7 }, awayTeam: { id: 8 }, playerByGameStats: { homeTeam: { forwards: [{ sweaterNumber: 9, playerId: 901 }], defense: [{ sweaterNumber: 12, playerId: 912 }], goalies: [] }, awayTeam: { forwards: [], defense: [], goalies: [] } } };
  const { data } = shiftsFromReports(box, html, '');
  assert.equal(data.length, 3);
  assert.deepEqual(data[0], { playerId: 901, teamId: 7, period: 1, startTime: '0:00', endTime: '0:45', typeCode: 517 });
});
