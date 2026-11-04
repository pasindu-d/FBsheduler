import { config } from './config';
import { listFolder, isSpreadsheet, isImage, downloadFile } from './drive';
import { parseWorkbook } from './sheet';
import { getScheduledTimes, schedulePost } from './facebook';

export function formatLocal(ms) {
  const d = new Date(ms + config.tzOffsetMinutes * 60000);
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  let h = d.getUTCHours();
  const ap = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  const mi = String(d.getUTCMinutes()).padStart(2, '0');
  return `${days[d.getUTCDay()]} ${d.getUTCDate()} ${months[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${h}:${mi} ${ap}`;
}

/** Reads the folder + sheet and works out what should happen to each row. */
export async function buildPlan() {
  const files = await listFolder();
  const sheets = files
    .filter(isSpreadsheet)
    .sort((a, b) => (b.modifiedTime || '').localeCompare(a.modifiedTime || ''));
  const images = files.filter(isImage);

  let sheetFile = sheets[0];
  if (config.sheetFileName) {
    sheetFile = sheets.find((f) => f.name.toLowerCase() === config.sheetFileName.toLowerCase()) || null;
  }
  if (!sheetFile) {
    return {
      error: config.sheetFileName
        ? `No spreadsheet named "${config.sheetFileName}" in the Drive folder.`
        : 'No Excel file or Google Sheet found in the Drive folder.',
      imageCount: images.length,
      posts: [],
    };
  }

  const buffer = await downloadFile(sheetFile);
  const parsed = parseWorkbook(buffer, {
    images,
    settings: {
      columns: config.columns,
      dateOrder: config.dateOrder,
      tzOffsetMinutes: config.tzOffsetMinutes,
      startDate: config.startDate,
      sheetTab: config.sheetTab,
      allowTextOnly: config.allowTextOnly,
    },
  });

  const { times: scheduled, warning: scheduledWarning } = await getScheduledTimes();
  const now = Date.now();
  const minAt = now + config.minLeadMinutes * 60000;
  const maxAt = now + config.maxDaysAhead * 86400000;

  for (const p of parsed.posts) {
    if (p.when) p.whenLabel = formatLocal(p.when);
    if (p.problems.length) {
      p.status = 'problem';
    } else if (scheduled.has(Math.round(p.when / 1000))) {
      p.status = 'scheduled';
    } else if (p.when < now) {
      p.status = 'past';
    } else if (p.when < minAt) {
      p.status = 'too-soon';
    } else if (p.when > maxAt) {
      p.status = 'later';
    } else {
      p.status = 'ready';
    }
  }

  const counts = {};
  for (const p of parsed.posts) counts[p.status] = (counts[p.status] || 0) + 1;

  return {
    sheetFile: { id: sheetFile.id, name: sheetFile.name, modifiedTime: sheetFile.modifiedTime },
    otherSheets: sheets.filter((s) => s.id !== sheetFile.id).map((s) => s.name),
    imageCount: images.length,
    tab: parsed.tabName,
    tabs: parsed.tabs,
    headers: parsed.headers,
    mapping: parsed.mapping,
    imageMode: parsed.imageMode,
    scheduledWarning,
    counts,
    posts: parsed.posts,
  };
}

/**
 * Schedules up to `limit` ready posts. Stops early when `deadline` (epoch ms) is near,
 * so it stays inside Vercel's function time limit. Call again to continue.
 */
export async function runBatch({ limit = 5, deadline = Date.now() + 50000 } = {}) {
  const plan = await buildPlan();
  if (plan.error) return { error: plan.error, results: [], remaining: 0 };

  const ready = plan.posts.filter((p) => p.status === 'ready').sort((a, b) => a.when - b.when);
  const results = [];
  for (const post of ready.slice(0, limit)) {
    if (Date.now() > deadline - 12000) break;
    try {
      const images = [];
      for (const img of post.images) {
        images.push({ buffer: await downloadFile(img), mimeType: img.mimeType, name: img.name });
      }
      const id = await schedulePost({ message: post.caption, images, whenMs: post.when });
      results.push({ row: post.row, whenLabel: post.whenLabel, ok: true, id });
    } catch (e) {
      results.push({ row: post.row, whenLabel: post.whenLabel, ok: false, error: e.message });
    }
  }
  const failed = results.filter((r) => !r.ok).length;
  const done = results.filter((r) => r.ok).length;
  return { results, remaining: Math.max(0, ready.length - done - failed), done, failed };
}
