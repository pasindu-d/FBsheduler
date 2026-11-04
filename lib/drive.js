import { JWT } from 'google-auth-library';
import { config } from './config';

const DRIVE = 'https://www.googleapis.com/drive/v3';
const SHEET_MIME = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: 'application/vnd.ms-excel',
  gsheet: 'application/vnd.google-apps.spreadsheet',
  csv: 'text/csv',
};

let client;
function getClient() {
  if (client) return client;
  let creds;
  try {
    creds = JSON.parse(config.serviceAccountJson);
  } catch {
    // Allow the JSON to be pasted base64-encoded too.
    creds = JSON.parse(Buffer.from(config.serviceAccountJson, 'base64').toString('utf8'));
  }
  client = new JWT({
    email: creds.client_email,
    key: String(creds.private_key).replace(/\\n/g, '\n'),
    scopes: ['https://www.googleapis.com/auth/drive.readonly'],
  });
  return client;
}

export function serviceAccountEmail() {
  if (!config.serviceAccountJson) return null;
  try {
    return JSON.parse(config.serviceAccountJson).client_email;
  } catch {
    try {
      return JSON.parse(Buffer.from(config.serviceAccountJson, 'base64').toString('utf8')).client_email;
    } catch {
      return null;
    }
  }
}

// Two ways to reach Drive:
//  - GOOGLE_API_KEY: simple key; the folder must be shared "Anyone with the link can view".
//  - GOOGLE_SERVICE_ACCOUNT_JSON: private access; share the folder with the service account email.
const useApiKey = () => Boolean(config.googleApiKey);

async function authHeaders() {
  if (useApiKey()) return {};
  const { token } = await getClient().getAccessToken();
  return { Authorization: `Bearer ${token}` };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Google sometimes answers "slow down" (403 "Sorry…" page, 429, 5xx) when files are
// downloaded quickly. Retry a couple of times with a pause, then give a clear message.
async function driveFetch(url) {
  if (useApiKey()) {
    const u = new URL(url);
    u.searchParams.set('key', config.googleApiKey);
    url = u.toString();
  }
  const delays = [0, 3000, 8000];
  let lastStatus = 0;
  let lastBody = '';
  for (const d of delays) {
    if (d) await wait(d);
    const res = await fetch(url, { headers: await authHeaders(), cache: 'no-store' });
    if (res.ok) return res;
    lastStatus = res.status;
    lastBody = await res.text();
    const throttled = res.status === 429 || res.status >= 500 || (res.status === 403 && /<html|rateLimit|userRateLimit|quota/i.test(lastBody));
    if (!throttled) break;
  }
  if (/<html/i.test(lastBody) || lastStatus === 429 || /rateLimit|quota/i.test(lastBody)) {
    throw new Error(
      `Google Drive error ${lastStatus}: Google is temporarily limiting downloads (too many in a short time). ` +
        'Wait 30–60 minutes, then click Refresh and Schedule again — already-scheduled posts are skipped.',
    );
  }
  throw new Error(`Google Drive error ${lastStatus}: ${lastBody.slice(0, 300)}`);
}

// Public image links that don't count against the Drive API download limit.
// Used as a fallback for "Anyone with the link" files.
async function fetchPublicImage(id, size) {
  const urls = [
    `https://lh3.googleusercontent.com/d/${id}=${size === 'full' ? 's0' : `w${size}`}`,
    `https://drive.google.com/thumbnail?id=${id}&sz=w${size === 'full' ? 3000 : size}`,
  ];
  for (const u of urls) {
    try {
      const res = await fetch(u, { redirect: 'follow', cache: 'no-store' });
      const type = res.headers.get('content-type') || '';
      if (res.ok && type.startsWith('image/')) {
        return { body: Buffer.from(await res.arrayBuffer()), type };
      }
    } catch {
      /* try next */
    }
  }
  return null;
}

export async function listFolder(folderId = config.driveFolderId) {
  const files = [];
  let pageToken;
  do {
    const params = new URLSearchParams({
      q: `'${folderId}' in parents and trashed = false`,
      fields: 'nextPageToken, files(id, name, mimeType, modifiedTime, size, thumbnailLink)',
      pageSize: '1000',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
    });
    if (pageToken) params.set('pageToken', pageToken);
    const res = await driveFetch(`${DRIVE}/files?${params}`);
    const data = await res.json();
    files.push(...data.files);
    pageToken = data.nextPageToken;
  } while (pageToken);
  return files;
}

export function isSpreadsheet(f) {
  return Object.values(SHEET_MIME).includes(f.mimeType) || /\.(xlsx|xls|csv)$/i.test(f.name);
}

export function isImage(f) {
  return f.mimeType?.startsWith('image/');
}

export async function downloadFile(file) {
  if (file.mimeType === SHEET_MIME.gsheet) {
    const params = new URLSearchParams({ mimeType: SHEET_MIME.xlsx });
    const res = await driveFetch(`${DRIVE}/files/${file.id}/export?${params}`);
    return Buffer.from(await res.arrayBuffer());
  }
  try {
    const res = await driveFetch(`${DRIVE}/files/${file.id}?alt=media&supportsAllDrives=true`);
    return Buffer.from(await res.arrayBuffer());
  } catch (e) {
    // For images shared publicly, fall back to Google's public image link.
    if (useApiKey() && file.mimeType?.startsWith('image/')) {
      const pub = await fetchPublicImage(file.id, 'full');
      if (pub) return pub.body;
    }
    throw e;
  }
}

export async function getFileMeta(id) {
  const params = new URLSearchParams({
    fields: 'id, name, mimeType, parents, thumbnailLink',
    supportsAllDrives: 'true',
  });
  const res = await driveFetch(`${DRIVE}/files/${id}?${params}`);
  return res.json();
}

// Small preview image for the dashboard (falls back to the full file).
export async function fetchThumbnail(file) {
  if (useApiKey()) {
    // Public thumbnail first, so previews don't use up the Drive download allowance.
    const pub = await fetchPublicImage(file.id, 400);
    if (pub) return pub;
  }
  if (file.thumbnailLink && !useApiKey()) {
    try {
      const link = file.thumbnailLink.replace(/=s\d+$/, '=s400');
      const res = await fetch(link, { headers: await authHeaders() });
      if (res.ok) {
        return { body: Buffer.from(await res.arrayBuffer()), type: res.headers.get('content-type') || 'image/jpeg' };
      }
    } catch {
      /* fall through */
    }
  }
  return { body: await downloadFile(file), type: file.mimeType || 'image/jpeg' };
}
