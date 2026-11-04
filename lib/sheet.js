import * as XLSX from 'xlsx';

const MONTHS = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const has = (h, ...words) => words.some((w) => h.includes(w));

// ---------- column detection ----------

function detectColumns(headers, overrides = {}) {
  const n = headers.map(norm);
  const find = (test) => n.findIndex((h, i) => h && test(h, i));
  const byName = (name) => (name ? n.indexOf(norm(name)) : -1);

  const cols = {};
  cols.datetime = byName(overrides.datetime);
  if (cols.datetime < 0) {
    cols.datetime = find((h) =>
      h === 'datetime' || (h.includes('date') && h.includes('time')) ||
      has(h, 'scheduledat', 'scheduledfor', 'publishat', 'publishtime', 'scheduleddatetime'));
  }
  cols.date = byName(overrides.date);
  if (cols.date < 0) cols.date = find((h, i) => i !== cols.datetime && h.includes('date') && !h.includes('time') && !h.includes('update'));
  cols.time = byName(overrides.time);
  if (cols.time < 0) {
    cols.time = find((h, i) => i !== cols.datetime &&
      (h.includes('time') || h === 'slot' || h === 'timeslot' || h === 'hour' || h === 'posttime') && !h.includes('date'));
  }
  cols.day = byName(overrides.day);
  if (cols.day < 0) cols.day = find((h) => /^day(no|num|number)?$/.test(h));

  cols.hashtags = byName(overrides.hashtags);
  if (cols.hashtags < 0) cols.hashtags = find((h) => has(h, 'hashtag') || h === 'tags');

  cols.image = byName(overrides.image);
  if (cols.image < 0) {
    cols.image = find((h) =>
      has(h, 'filename', 'imagefile', 'imagename', 'photofile', 'photoname', 'file') &&
      !has(h, 'prompt', 'description', 'idea'));
  }
  if (cols.image < 0) {
    cols.image = find((h) =>
      has(h, 'image', 'photo', 'picture', 'img', 'pic') &&
      !has(h, 'prompt', 'description', 'idea', 'caption', 'text', 'style', 'type', 'concept', 'theme'));
  }

  cols.caption = byName(overrides.caption);
  if (cols.caption < 0) {
    const prefs = ['caption', 'posttext', 'postcaption', 'message', 'postcontent', 'content', 'copy', 'body', 'text'];
    for (const p of prefs) {
      cols.caption = find((h, i) => i !== cols.hashtags && i !== cols.image && h.includes(p) && !has(h, 'prompt', 'image', 'hashtag'));
      if (cols.caption >= 0) break;
    }
  }
  if (cols.caption < 0) cols.caption = find((h) => h === 'post');

  const named = {};
  for (const [k, i] of Object.entries(cols)) named[k] = i >= 0 ? headers[i] : null;
  return { index: cols, named };
}

function findHeaderRow(rows) {
  // The header row is the first of the top 15 rows that has a caption-like column
  // and at least one date/time/day column.
  for (let r = 0; r < Math.min(rows.length, 15); r++) {
    const headers = rows[r].map((c) => String(c ?? '').trim());
    if (headers.filter(Boolean).length < 2) continue;
    const { index } = detectColumns(headers);
    if (index.caption >= 0 && (index.date >= 0 || index.datetime >= 0 || index.time >= 0 || index.day >= 0)) return r;
  }
  return rows.findIndex((row) => row.filter((c) => String(c ?? '').trim()).length >= 2);
}

// ---------- date / time parsing ----------

function serialToParts(serial) {
  const ms = Math.round((serial - 25569) * 86400 * 1000); // Excel epoch 1899-12-30
  const d = new Date(ms);
  return {
    date: { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() },
    time: { h: d.getUTCHours(), mi: d.getUTCMinutes() },
    hasTime: serial % 1 !== 0,
  };
}

function validDate(p) {
  return p && p.m >= 1 && p.m <= 12 && p.d >= 1 && p.d <= 31 && p.y > 2000 && p.y < 2100 ? p : null;
}

export function parseDateValue(v, dateOrder = 'DMY') {
  if (v === '' || v === null || v === undefined) return null;
  if (typeof v === 'number') return v > 20000 ? validDate(serialToParts(v).date) : null;
  if (v instanceof Date) return validDate({ y: v.getUTCFullYear(), m: v.getUTCMonth() + 1, d: v.getUTCDate() });
  const s = String(v).trim().toLowerCase();

  let m = s.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return validDate({ y: +m[1], m: +m[2], d: +m[3] });

  m = s.match(/(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if (m) {
    let a = +m[1], b = +m[2], y = +m[3];
    if (y < 100) y += 2000;
    let day = a, mon = b;
    if (dateOrder === 'MDY') { day = b; mon = a; }
    if (mon > 12 && day <= 12) [day, mon] = [mon, day];
    return validDate({ y, m: mon, d: day });
  }

  const month = (word) => MONTHS[word.slice(0, 4)] ?? MONTHS[word.slice(0, 3)];
  m = s.match(/(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,})\.?,?\s+(\d{4})/);
  if (m && month(m[2])) return validDate({ y: +m[3], m: month(m[2]), d: +m[1] });
  m = s.match(/([a-z]{3,})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/);
  if (m && month(m[1])) return validDate({ y: +m[3], m: month(m[1]), d: +m[2] });
  return null;
}

export function parseTimeValue(v) {
  if (v === '' || v === null || v === undefined) return null;
  if (typeof v === 'number') {
    const frac = v % 1;
    if (v > 1 && frac === 0) return null;
    const mins = Math.round(frac * 24 * 60);
    return { h: Math.floor(mins / 60) % 24, mi: mins % 60 };
  }
  if (v instanceof Date) return { h: v.getUTCHours(), mi: v.getUTCMinutes() };
  const s = String(v).trim().toLowerCase();
  // 7:30 pm · 07:30 · 19.30 · 7 pm · 7pm · 7.30 a.m. — needs a colon/dot or am/pm.
  const hit = [...s.matchAll(/(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?/g)]
    .find((x) => x[2] !== undefined || x[3] !== undefined);
  if (!hit) return null;
  let h = +hit[1];
  const mi = hit[2] ? +hit[2] : 0;
  const ap = hit[3]?.[0];
  if (ap === 'p' && h < 12) h += 12;
  if (ap === 'a' && h === 12) h = 0;
  if (h > 23 || mi > 59) return null;
  return { h, mi };
}

function parseDateTimeValue(v, dateOrder) {
  if (typeof v === 'number' && v > 20000) {
    const p = serialToParts(v);
    return { date: validDate(p.date), time: p.hasTime ? p.time : null };
  }
  if (v instanceof Date) return { date: parseDateValue(v), time: parseTimeValue(v) };
  const s = String(v ?? '');
  const date = parseDateValue(s, dateOrder);
  // Remove the date part before looking for a time, so "2026-11-05" isn't read as a time.
  const rest = s
    .replace(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/, ' ')
    .replace(/(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/, ' ');
  return { date, time: parseTimeValue(rest) };
}

export function toEpoch(date, time, tzOffsetMinutes) {
  return Date.UTC(date.y, date.m - 1, date.d, time.h, time.mi) - tzOffsetMinutes * 60000;
}

// ---------- images ----------

const stripExt = (name) => String(name).replace(/\.[a-z0-9]{2,5}$/i, '');
const naturalSort = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });

function resolveImages(cell, images) {
  const text = String(cell ?? '').trim();
  if (!text) return { found: [], missing: [] };
  const parts = text.split(/[\n,;|]+/).map((p) => p.trim()).filter(Boolean);
  const found = [];
  const missing = [];
  for (const part of parts) {
    const idMatch = part.match(/\/d\/([\w-]{20,})|[?&]id=([\w-]{20,})/);
    let img = null;
    if (idMatch) img = images.find((f) => f.id === (idMatch[1] || idMatch[2]));
    if (!img) img = images.find((f) => f.name.toLowerCase() === part.toLowerCase());
    if (!img) img = images.find((f) => norm(stripExt(f.name)) === norm(stripExt(part)));
    if (img) found.push(img);
    else missing.push(part);
  }
  return { found, missing };
}

// ---------- main ----------

export function parseWorkbook(buffer, { images, settings }) {
  const wb = XLSX.read(buffer, { type: 'buffer', cellDates: false });
  const tabName = settings.sheetTab && wb.SheetNames.includes(settings.sheetTab) ? settings.sheetTab : wb.SheetNames[0];
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[tabName], { header: 1, raw: true, defval: '' });

  const headerRow = findHeaderRow(rows);
  if (headerRow < 0) return { tabName, tabs: wb.SheetNames, headers: [], mapping: {}, posts: [] };
  const headers = rows[headerRow].map((c) => String(c ?? '').trim());
  const { index: col, named } = detectColumns(headers, settings.columns);

  const sortedImages = [...images].sort(naturalSort);
  const useOrder = col.image < 0;
  const imageMode = useOrder ? 'by-order' : 'by-name';
  const startDate = settings.startDate ? parseDateValue(settings.startDate, 'YMD') : null;

  const posts = [];
  let postIndex = 0;
  for (let r = headerRow + 1; r < rows.length; r++) {
    const row = rows[r];
    const cell = (i) => (i >= 0 ? row[i] : '');
    const captionRaw = String(cell(col.caption) ?? '').trim();
    if (!captionRaw && !String(cell(col.image) ?? '').trim()) continue; // blank row

    const post = { row: r + 1, problems: [] };

    // Caption + hashtags (hashtags appended only if they aren't already in the caption).
    let caption = captionRaw;
    const tags = String(cell(col.hashtags) ?? '').trim();
    if (tags && !caption.includes(tags)) caption = caption ? `${caption}\n\n${tags}` : tags;
    post.caption = caption;
    if (!caption) post.problems.push('No caption');

    // Date & time
    let date = null;
    let time = null;
    if (col.datetime >= 0) {
      const dt = parseDateTimeValue(cell(col.datetime), settings.dateOrder);
      date = dt.date;
      time = dt.time;
    }
    if (!date && col.date >= 0) {
      const raw = cell(col.date);
      date = parseDateValue(raw, settings.dateOrder);
      if (!time) time = parseTimeValue(typeof raw === 'number' ? (raw % 1 ? raw : '') : String(raw).replace(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})|(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/, ' '));
    }
    if (!date && col.day >= 0 && startDate) {
      const dayNum = parseInt(String(cell(col.day)).replace(/\D+/g, ''), 10);
      if (dayNum >= 1) {
        const d = new Date(Date.UTC(startDate.y, startDate.m - 1, startDate.d + dayNum - 1));
        date = { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() };
      }
    }
    if (col.time >= 0) time = parseTimeValue(cell(col.time)) || time;

    if (!date) {
      post.problems.push(col.day >= 0 && !startDate ? 'No date (sheet uses Day numbers — set START_DATE)' : 'Date not understood');
    }
    if (!time) post.problems.push('Time not understood');
    if (date && time) post.when = toEpoch(date, time, settings.tzOffsetMinutes);

    // Images
    if (useOrder) {
      const img = sortedImages[postIndex];
      post.images = img ? [img] : [];
      if (!img) post.problems.push('No image left in folder for this row');
    } else {
      const { found, missing } = resolveImages(cell(col.image), images);
      post.images = found;
      if (missing.length) post.problems.push(`Image not found in folder: ${missing.join(', ')}`);
      else if (!found.length && !settings.allowTextOnly) post.problems.push('No image listed');
    }
    post.images = post.images.map((f) => ({ id: f.id, name: f.name, mimeType: f.mimeType }));

    postIndex++;
    posts.push(post);
  }

  return { tabName, tabs: wb.SheetNames, headers, mapping: named, imageMode, posts };
}
