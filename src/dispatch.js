// Kicks the "Publish site" GitHub Actions workflow from the live Worker's cron.
//
// GitHub drops most runs of a workflow's own `schedule:` trigger (often 1 to 6 a day
// instead of 96), so the Worker, whose cron is reliable, asks for a run itself.
// Needs the Worker secret GH_DISPATCH_TOKEN: a fine-grained token for this repo with
// "Actions: read and write". Without it, the cron does nothing.

export const REPO = 'xdionx/hockey-visual';
export const WORKFLOW = 'publish.yml';
const API = 'https://api.github.com';

// Waiting states. A run already sits in the queue, so a new request would only replace it.
const WAITING = new Set(['queued', 'pending', 'waiting', 'requested']);

export async function dispatchPublish(token, fetchFn = fetch) {
  if (!token) return { ok: false, skipped: 'no GH_DISPATCH_TOKEN secret' };
  const headers = {
    accept: 'application/vnd.github+json',
    authorization: `Bearer ${token}`,
    'user-agent': 'hockey-visual-live-cron',
    'x-github-api-version': '2022-11-28',
  };
  // The workflow's concurrency group keeps one pending run; a newer request cancels it.
  // Skip when one is already waiting, so a pending push run is never swapped out.
  const list = await fetchFn(`${API}/repos/${REPO}/actions/workflows/${WORKFLOW}/runs?per_page=10`, { headers });
  if (list.ok) {
    const { workflow_runs: runs = [] } = await list.json();
    if (runs.some((r) => WAITING.has(r.status))) return { ok: true, skipped: 'a run is already waiting' };
  }
  let res;
  for (let i = 0; i < 3; i++) {
    // The dispatch API sometimes answers 5xx; try again a couple of times.
    res = await fetchFn(`${API}/repos/${REPO}/actions/workflows/${WORKFLOW}/dispatches`, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ ref: 'main' }),
    });
    if (res.status < 500) break;
  }
  return { ok: res.status === 204, status: res.status, body: res.status === 204 ? '' : (await res.text()).slice(0, 300) };
}
