import { checkPassword, config } from '@/lib/config';
import { getFileMeta, fetchThumbnail } from '@/lib/drive';

export const dynamic = 'force-dynamic';

// Preview thumbnails for the dashboard. Only serves images inside the configured folder.
export async function GET(request) {
  if (!checkPassword(request)) return new Response('Unauthorized', { status: 401 });
  const id = new URL(request.url).searchParams.get('id');
  if (!id) return new Response('Missing id', { status: 400 });
  try {
    const meta = await getFileMeta(id);
    if (!meta.parents?.includes(config.driveFolderId) || !meta.mimeType?.startsWith('image/')) {
      return new Response('Not found', { status: 404 });
    }
    const { body, type } = await fetchThumbnail(meta);
    return new Response(body, { headers: { 'Content-Type': type, 'Cache-Control': 'private, max-age=3600' } });
  } catch (e) {
    return new Response(e.message, { status: 500 });
  }
}
