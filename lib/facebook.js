import { config } from './config';

const base = () => `https://graph.facebook.com/${config.fbApiVersion}`;

// FB_PAGE_TOKEN may be a Page token or a user token. If it's a user token, swap it
// for the page's own token (posting scheduled/unpublished content requires the page token).
let cachedToken = null;
let tokenKind = null;
async function pageToken() {
  if (cachedToken) return cachedToken;
  const url = new URL(`${base()}/${config.fbPageId}`);
  url.searchParams.set('fields', 'access_token');
  url.searchParams.set('access_token', config.fbPageToken);
  try {
    const res = await fetch(url, { cache: 'no-store' });
    const data = await res.json();
    if (data.access_token && data.access_token !== config.fbPageToken) {
      cachedToken = data.access_token;
      tokenKind = 'user-token-exchanged';
      return cachedToken;
    }
  } catch {
    /* use the token as given */
  }
  cachedToken = config.fbPageToken;
  tokenKind = 'page-token';
  return cachedToken;
}

export function getTokenKind() {
  return tokenKind;
}

// Diagnostics shown on the dashboard: what kind of token is in FB_PAGE_TOKEN and what it can do.
export async function checkToken() {
  const raw = config.fbPageToken || '';
  const get = async (path, params = {}) => {
    const url = new URL(`${base()}/${path}`);
    for (const [k, v] of Object.entries({ ...params, access_token: raw })) url.searchParams.set(k, v);
    const res = await fetch(url, { cache: 'no-store' });
    return res.json().catch(() => ({}));
  };
  const out = { tokenEnds: raw.slice(-6), pageIdSetting: config.fbPageId };

  const me = await get('me', { fields: 'id,name' });
  if (me.error) {
    out.meError = me.error.message;
    return out;
  }
  out.tokenBelongsTo = me.name;
  out.type = me.id === config.fbPageId ? 'Page token (correct)' : 'User token';

  if (out.type === 'User token') {
    const perms = await get('me/permissions');
    out.granted = (perms.data || []).filter((p) => p.status === 'granted').map((p) => p.permission);
    out.declined = (perms.data || []).filter((p) => p.status !== 'granted').map((p) => p.permission);
    const accounts = await get('me/accounts', { fields: 'id,name,tasks', limit: '100' });
    if (accounts.error) out.accountsError = accounts.error.message;
    else {
      out.pagesThisUserManages = (accounts.data || []).map((a) => ({
        name: a.name,
        id: a.id,
        tasks: a.tasks,
        matchesFB_PAGE_ID: a.id === config.fbPageId,
      }));
    }
    const exch = await get(config.fbPageId, { fields: 'access_token' });
    out.pageTokenExchange = exch.access_token ? 'worked' : `failed: ${exch.error?.message || 'no page token returned'}`;
  }
  return out;
}

async function graph(path, { method = 'GET', params = {}, body } = {}) {
  const token = await pageToken();
  const url = new URL(`${base()}/${path}`);
  if (method === 'GET') {
    for (const [k, v] of Object.entries({ ...params, access_token: token })) url.searchParams.set(k, v);
  }
  let reqBody = body;
  if (method === 'POST' && !body) {
    reqBody = new URLSearchParams({ ...params, access_token: token });
  }
  const res = await fetch(url, { method, body: reqBody, cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) {
    const e = data.error || {};
    throw new Error(`Facebook: ${e.message || res.statusText}${e.code ? ` (code ${e.code})` : ''}`);
  }
  return data;
}

export async function getPageInfo() {
  return graph(config.fbPageId, { params: { fields: 'id,name,link' } });
}

function toSeconds(t) {
  if (t === undefined || t === null) return null;
  if (typeof t === 'number') return t;
  if (/^\d+$/.test(String(t))) return Number(t);
  const ms = Date.parse(t);
  return Number.isNaN(ms) ? null : Math.round(ms / 1000);
}

// Times (unix seconds) that already have a scheduled post on the page,
// so running the scheduler twice never creates duplicates.
export async function getScheduledTimes() {
  const times = new Set();
  const collect = async (edge, extra = {}) => {
    let after;
    for (let page = 0; page < 20; page++) {
      const params = { fields: 'id,scheduled_publish_time', limit: '100', ...extra };
      if (after) params.after = after;
      const data = await graph(`${config.fbPageId}/${edge}`, { params });
      for (const p of data.data || []) {
        const s = toSeconds(p.scheduled_publish_time);
        if (s) times.add(s);
      }
      after = data.paging?.cursors?.after;
      if (!data.paging?.next || !after) break;
    }
  };
  // Never throws: if Facebook won't list scheduled posts, scheduling still works,
  // but the dashboard warns that it can't detect duplicates.
  const errors = [];
  for (const [edge, extra] of [
    ['scheduled_posts', {}],
    ['feed', { is_published: 'false' }],
  ]) {
    try {
      await collect(edge, extra);
      return { times, warning: null };
    } catch (e) {
      errors.push(`${edge}: ${e.message.replace(/^Facebook: /, '')}`);
    }
  }
  return {
    times,
    warning: `Couldn't read the page's scheduled posts, so already-scheduled rows can't be detected (${errors.join(' | ')}).`,
  };
}

async function uploadUnpublishedPhoto(buffer, mimeType, filename) {
  const form = new FormData();
  form.set('access_token', await pageToken());
  form.set('published', 'false');
  form.set('temporary', 'true');
  form.set('source', new Blob([buffer], { type: mimeType || 'image/jpeg' }), filename || 'image.jpg');
  const res = await fetch(`${base()}/${config.fbPageId}/photos`, { method: 'POST', body: form });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) {
    throw new Error(`Facebook photo upload: ${data.error?.message || res.statusText}`);
  }
  return data.id;
}

/**
 * Creates a scheduled post on the page.
 * images: [{ buffer, mimeType, name }]
 * whenMs: publish time in epoch milliseconds
 */
export async function schedulePost({ message, images, whenMs }) {
  const photoIds = [];
  for (const img of images) {
    photoIds.push(await uploadUnpublishedPhoto(img.buffer, img.mimeType, img.name));
  }
  const params = {
    message: message || '',
    published: 'false',
    scheduled_publish_time: String(Math.round(whenMs / 1000)),
  };
  photoIds.forEach((id, i) => {
    params[`attached_media[${i}]`] = JSON.stringify({ media_fbid: id });
  });
  const data = await graph(`${config.fbPageId}/feed`, { method: 'POST', params });
  return data.id;
}
