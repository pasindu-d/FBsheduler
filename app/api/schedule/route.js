import { checkPassword } from '@/lib/config';
import { runBatch } from '@/lib/scheduler';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(request) {
  if (!checkPassword(request)) return Response.json({ error: 'Wrong password' }, { status: 401 });
  const { limit } = await request.json().catch(() => ({}));
  try {
    const out = await runBatch({ limit: Math.min(Number(limit) || 4, 10), deadline: Date.now() + 55000 });
    return Response.json(out);
  } catch (e) {
    return Response.json({ error: e.message }, { status: 500 });
  }
}
