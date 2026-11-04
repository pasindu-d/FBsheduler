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

async function driveFetch(url) {
  if (useApiKey()) {
    const u = new URL(url);
    u.searchParams.set('key', config.googleApiKey);
    url = u.toString();
  }
  const res = await fetch(url, { headers: await authHeaders(), cache: 'no-store' });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Google Drive error ${res.status}: ${body.slice(0, 300)}`);
  }
  return res;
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
  const res = await driveFetch(`${DRIVE}/files/${file.id}?alt=media&supportsAllDrives=true`);
  return Buffer.from(await res.arrayBuffer());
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
