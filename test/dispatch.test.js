import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dispatchPublish } from '../src/dispatch.js';

function fake(runs, dispatchStatuses = [204]) {
  const calls = [];
  const fn = async (url, opts = {}) => {
    calls.push({ url, opts });
    if (url.endsWith('/dispatches')) {
      const status = dispatchStatuses.shift() ?? 204;
      return { status, ok: status < 300, text: async () => 'err' };
    }
    return { ok: true, json: async () => ({ workflow_runs: runs }) };
  };
  return { fn, calls };
}

test('no token: does nothing', async () => {
  const { fn, calls } = fake([]);
  const out = await dispatchPublish('', fn);
  assert.equal(out.ok, false);
  assert.equal(calls.length, 0);
});

test('dispatches on main when nothing is waiting', async () => {
  const { fn, calls } = fake([{ status: 'in_progress' }, { status: 'completed' }]);
  const out = await dispatchPublish('t', fn);
  assert.equal(out.ok, true);
  const d = calls.find((c) => c.url.endsWith('/dispatches'));
  assert.equal(d.opts.method, 'POST');
  assert.deepEqual(JSON.parse(d.opts.body), { ref: 'main' });
  assert.equal(d.opts.headers.authorization, 'Bearer t');
  assert.ok(d.opts.headers['user-agent']);
});

test('skips when a run is already queued', async () => {
  const { fn, calls } = fake([{ status: 'queued' }]);
  const out = await dispatchPublish('t', fn);
  assert.equal(out.skipped, 'a run is already waiting');
  assert.ok(!calls.some((c) => c.url.endsWith('/dispatches')));
});

test('retries a 5xx answer', async () => {
  const { fn, calls } = fake([], [500, 204]);
  const out = await dispatchPublish('t', fn);
  assert.equal(out.ok, true);
  assert.equal(calls.filter((c) => c.url.endsWith('/dispatches')).length, 2);
});
