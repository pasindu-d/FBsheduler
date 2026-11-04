import { checkPassword } from '@/lib/config';
import { listFolder, isImage, fetchThumbnail } from '@/lib/drive';

export const dynamic = 'force-dynamic';

// Short cache of the folder's images so the preview grid doesn't list the folder per image.
let cache = { at: 0, images: [] };
async function folderImages() {
  if (Date.now() - cache.at > 60000) {
    cache = { at: Date.now(), images: (await listFolder()).filter(isImage) };
  }
  return cache.images;
}

// Preview thumbnails for the dashboard. Only serves images inside the configured folder.
export async function GET(request) {
  if (!checkPassword(request)) return new Response('Unauthorized', { status: 401 });
  const id = new URL(request.url).searchParams.get('id');
  if (!id) return new Response('Missing id', { status: 400 });
  try {
    const file = (await folderImages()).find((f) => f.id === id);
    if (!file) return new Response('Not found', { status: 404 });
    const { body, type } = await fetchThumbnail(file);
    return new Response(body, { headers: { 'Content-Type': type, 'Cache-Control': 'private, max-age=3600' } });
  } catch (e) {
    return new Response(e.message, { status: 500 });
  }
}
