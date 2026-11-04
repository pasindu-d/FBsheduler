import { config } from '@/lib/config';
import { runBatch } from '@/lib/scheduler';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Called by Vercel once a day (see vercel.json). Schedules any rows that have
// come inside Facebook's 30-day scheduling window since the last run.
export async function GET(request) {
  const auth = request.headers.get('authorization');
  if (!config.cronSecret || auth !== `Bearer ${config.cronSecret}`) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const deadline = Date.now() + 55000;
  const all = [];
  try {
    while (Date.now() < deadline - 15000) {
      const out = await runBatch({ limit: 10, deadline });
      if (out.error) return Response.json(out, { status: 500 });
      all.push(...out.results);
      if (!out.done || !out.remaining) break;
    }
    return Response.json({ scheduled: all.filter((r) => r.ok).length, results: all });
  } catch (e) {
    return Response.json({ error: e.message, results: all }, { status: 500 });
  }
}
