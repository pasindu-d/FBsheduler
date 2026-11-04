import { checkPassword, missingConfig } from '@/lib/config';
import { buildPlan } from '@/lib/scheduler';
import { getPageInfo, checkToken } from '@/lib/facebook';
import { serviceAccountEmail } from '@/lib/drive';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const missing = missingConfig();
  if (missing.includes('APP_PASSWORD')) {
    return Response.json({ error: 'Set APP_PASSWORD in Vercel environment variables first.' }, { status: 500 });
  }
  if (!checkPassword(request)) return Response.json({ error: 'Wrong password' }, { status: 401 });
  if (missing.length) {
    return Response.json({ error: `Missing settings in Vercel: ${missing.join(', ')}` }, { status: 500 });
  }

  let page = null;
  let pageError = null;
  try {
    page = await getPageInfo();
  } catch (e) {
    pageError = e.message;
  }

  let tokenCheck = null;
  try {
    tokenCheck = await checkToken();
  } catch (e) {
    tokenCheck = { error: e.message };
  }

  try {
    const plan = await buildPlan({ fresh: true });
    return Response.json({ page, pageError, tokenCheck, serviceAccount: serviceAccountEmail(), ...plan });
  } catch (e) {
    return Response.json({ page, pageError, tokenCheck, serviceAccount: serviceAccountEmail(), error: e.message }, { status: 500 });
  }
}
