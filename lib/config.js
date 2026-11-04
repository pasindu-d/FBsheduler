// All settings come from Vercel environment variables.
function env(name, fallback) {
  const v = process.env[name];
  return v === undefined || v === '' ? fallback : v;
}

export const config = {
  appPassword: env('APP_PASSWORD'),
  cronSecret: env('CRON_SECRET'),

  driveFolderId: env('DRIVE_FOLDER_ID'),
  serviceAccountJson: env('GOOGLE_SERVICE_ACCOUNT_JSON'),
  googleApiKey: env('GOOGLE_API_KEY'), 

  fbPageId: env('FB_PAGE_ID'),
  fbPageToken: env('FB_PAGE_TOKEN'),
  fbApiVersion: env('FB_API_VERSION', 'v23.0'),

  // Times in the sheet are read as local time at this UTC offset.
  // Sri Lanka = +330 minutes (UTC+05:30), no daylight saving.
  tzOffsetMinutes: Number(env('TZ_OFFSET_MINUTES', '330')),
  // How dates like 05/11/2026 are read: DMY (5 Nov) or MDY (May 11).
  dateOrder: env('DATE_ORDER', 'DMY').toUpperCase(),
  // Used only when the sheet has a "Day" column (Day 1, Day 2…) and no date.
  startDate: env('START_DATE'),

  // Facebook accepts scheduled posts between 10 minutes and ~30 days ahead.
  minLeadMinutes: Number(env('MIN_LEAD_MINUTES', '15')),
  maxDaysAhead: Number(env('MAX_DAYS_AHEAD', '29')),

  // Optional: exact header names if auto-detection picks the wrong column.
  columns: {
    datetime: env('COL_DATETIME'),
    date: env('COL_DATE'),
    time: env('COL_TIME'),
    day: env('COL_DAY'),
    caption: env('COL_CAPTION'),
    hashtags: env('COL_HASHTAGS'),
    image: env('COL_IMAGE'),
  },
  // Optional: which tab of the workbook to read (default: first tab).
  sheetTab: env('SHEET_TAB'),
  // Optional: pin a specific spreadsheet file by name (default: newest in folder).
  sheetFileName: env('SHEET_FILE_NAME'),
  // Post rows that have no image as text-only posts (default: skip them).
  allowTextOnly: env('ALLOW_TEXT_ONLY', 'false') === 'true',
};

export function missingConfig() {
  const required = {
    APP_PASSWORD: config.appPassword,
    DRIVE_FOLDER_ID: config.driveFolderId,
    GOOGLE_API_KEY: config.googleApiKey || config.serviceAccountJson,
    FB_PAGE_ID: config.fbPageId,
    FB_PAGE_TOKEN: config.fbPageToken,
  };
  return Object.entries(required).filter(([, v]) => !v).map(([k]) => k);
}

export function checkPassword(request) {
  if (!config.appPassword) return false;
  const url = new URL(request.url);
  const given = request.headers.get('x-app-password') || url.searchParams.get('p');
  return given === config.appPassword;
}
