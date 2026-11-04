'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

const STATUS = {
  ready: { label: 'Ready to schedule', short: 'Ready' },
  scheduled: { label: 'Already scheduled on Facebook', short: 'Scheduled' },
  later: { label: 'More than 29 days ahead — scheduled automatically later', short: 'Later' },
  'too-soon': { label: 'Less than 15 minutes away', short: 'Too soon' },
  past: { label: 'Time has passed', short: 'Past' },
  problem: { label: 'Needs fixing in the sheet', short: 'Problem' },
};
const ORDER = ['ready', 'scheduled', 'later', 'problem', 'too-soon', 'past'];

function getStored() {
  try { return localStorage.getItem('fbsched-pw') || ''; } catch { return ''; }
}
function setStored(v) {
  try { v ? localStorage.setItem('fbsched-pw', v) : localStorage.removeItem('fbsched-pw'); } catch { /* ignore */ }
}

export default function Home() {
  const [pw, setPw] = useState('');
  const [authed, setAuthed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');
  const [running, setRunning] = useState(false);
  const [log, setLog] = useState([]);

  const load = useCallback(async (password) => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/plan', { headers: { 'x-app-password': password }, cache: 'no-store' });
      const json = await res.json();
      if (res.status === 401) {
        setAuthed(false);
        setStored('');
        setError('Wrong password.');
        return;
      }
      setAuthed(true);
      setStored(password);
      setData(json);
      if (json.error) setError(json.error);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const saved = getStored();
    if (saved) {
      setPw(saved);
      load(saved);
    }
  }, [load]);

  const scheduleAll = async () => {
    setRunning(true);
    setLog([]);
    let total = 0;
    try {
      for (let round = 0; round < 60; round++) {
        const res = await fetch('/api/schedule', {
          method: 'POST',
          headers: { 'x-app-password': pw, 'Content-Type': 'application/json' },
          body: JSON.stringify({ limit: 4 }),
        });
        const out = await res.json();
        if (out.error) {
          setLog((l) => [...l, { ok: false, text: out.error }]);
          break;
        }
        setLog((l) => [
          ...l,
          ...out.results.map((r) => ({
            ok: r.ok,
            text: r.ok ? `Row ${r.row} — scheduled for ${r.whenLabel}` : `Row ${r.row} — ${r.error}`,
          })),
        ]);
        total += out.done;
        if (!out.remaining || !out.done) break;
      }
      setLog((l) => [...l, { ok: true, text: `Finished. ${total} post${total === 1 ? '' : 's'} scheduled.` }]);
    } catch (e) {
      setLog((l) => [...l, { ok: false, text: e.message }]);
    } finally {
      setRunning(false);
      load(pw);
    }
  };

  const posts = useMemo(() => {
    const all = data?.posts || [];
    const list = filter === 'all' ? all : all.filter((p) => p.status === filter);
    return [...list].sort((a, b) => (a.when || Infinity) - (b.when || Infinity) || a.row - b.row);
  }, [data, filter]);

  if (!authed) {
    return (
      <main className="wrap">
        <div className="card login">
          <h1>Post Scheduler</h1>
          <p className="sub" style={{ margin: 0 }}>Enter your app password to continue.</p>
          <form onSubmit={(e) => { e.preventDefault(); load(pw); }}>
            <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="Password" autoFocus />
            <button type="submit" disabled={!pw || loading} style={{ width: '100%' }}>
              {loading ? 'Checking…' : 'Open'}
            </button>
          </form>
          {error && <div className="alert error" style={{ marginTop: 14, marginBottom: 0 }}>{error}</div>}
        </div>
      </main>
    );
  }

  const counts = data?.counts || {};
  const readyCount = counts.ready || 0;
  const imgSrc = (id) => `/api/image?id=${encodeURIComponent(id)}&p=${encodeURIComponent(pw)}`;

  return (
    <main className="wrap">
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <div>
          <h1>Post Scheduler</h1>
          <p className="sub">Reads your Drive folder and schedules each row of the sheet on your Facebook page.</p>
        </div>
        <div className="spacer" />
        <button className="ghost" onClick={() => { setStored(''); setAuthed(false); setPw(''); setData(null); }}>
          Sign out
        </button>
      </div>

      {error && <div className="alert error">{error}</div>}
      {data?.pageError && (
        <div className="alert error">
          Facebook isn&apos;t connected: {data.pageError}. Check FB_PAGE_ID and FB_PAGE_TOKEN.
        </div>
      )}
      {error && /Drive error (400|403|404)/.test(error) && (
        <div className="alert info">
          {data?.serviceAccount ? (
            <>Share your Drive folder with <strong>{data.serviceAccount}</strong> (Viewer is enough), then refresh.</>
          ) : (
            <>
              Check that the Drive folder is shared as <strong>Anyone with the link → Viewer</strong>, that
              DRIVE_FOLDER_ID is right, and that the Google Drive API is enabled for your API key&apos;s project.
            </>
          )}
        </div>
      )}

      {data?.scheduledWarning && (
        <div className="alert info">
          {data.scheduledWarning} Click “Schedule” only once per sheet, and check Meta Business Suite → Planner
          before scheduling again.
        </div>
      )}

      <section className="card">
        <div className="facts">
          <div className="fact">
            <div className="label">Facebook page</div>
            <div className="value">{data?.page?.name || '—'}</div>
          </div>
          <div className="fact">
            <div className="label">Sheet</div>
            <div className="value">
              {data?.sheetFile?.name || '—'}
              {data?.tab && data?.tabs?.length > 1 ? ` · tab “${data.tab}”` : ''}
            </div>
          </div>
          <div className="fact">
            <div className="label">Images in folder</div>
            <div className="value">
              {data?.imageCount ?? '—'}
              {data?.imageMode === 'by-order' ? ' · matched in file-name order' : data?.imageMode ? ' · matched by file name' : ''}
            </div>
          </div>
          <div className="fact">
            <div className="label">Columns used</div>
            <div className="value" style={{ fontSize: 13 }}>
              {data?.mapping
                ? Object.entries(data.mapping).filter(([, v]) => v).map(([k, v]) => `${k}: “${v}”`).join(' · ') || 'none found'
                : '—'}
            </div>
          </div>
        </div>

        <div className="counts">
          {ORDER.filter((s) => counts[s]).map((s) => (
            <span key={s} className={`chip ${s}`} title={STATUS[s].label}>
              {counts[s]} {STATUS[s].short.toLowerCase()}
            </span>
          ))}
        </div>

        <div className="row" style={{ marginTop: 18 }}>
          <button onClick={scheduleAll} disabled={running || loading || !readyCount || !!data?.pageError}>
            {running ? 'Scheduling…' : `Schedule ${readyCount} ready post${readyCount === 1 ? '' : 's'}`}
          </button>
          <button className="ghost" onClick={() => load(pw)} disabled={loading || running}>
            {loading ? 'Refreshing…' : 'Refresh from Drive'}
          </button>
        </div>

        {log.length > 0 && (
          <div className="log">
            {log.map((l, i) => (
              <div key={i} style={{ color: l.ok ? 'var(--sage-deep)' : 'var(--rose)' }}>{l.text}</div>
            ))}
          </div>
        )}
      </section>

      {data?.tokenCheck && (
        <details className="card" open={data.tokenCheck.type !== 'Page token (correct)'}>
          <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
            Facebook token check:{' '}
            <span style={{ color: data.tokenCheck.type === 'Page token (correct)' ? 'var(--sage-deep)' : 'var(--rose)' }}>
              {data.tokenCheck.type || 'problem'}
            </span>
          </summary>
          <pre style={{ whiteSpace: 'pre-wrap', fontSize: 13, marginTop: 12 }}>
            {JSON.stringify(data.tokenCheck, null, 2)}
          </pre>
        </details>
      )}

      {data?.posts?.length > 0 && (
        <>
          <div className="filters">
            <button className={filter === 'all' ? '' : 'ghost'} onClick={() => setFilter('all')}>
              All {data.posts.length}
            </button>
            {ORDER.filter((s) => counts[s]).map((s) => (
              <button key={s} className={filter === s ? '' : 'ghost'} onClick={() => setFilter(s)}>
                {STATUS[s].short} {counts[s]}
              </button>
            ))}
          </div>
          <div className="posts">
            {posts.map((p) => <PostRow key={p.row} post={p} imgSrc={imgSrc} />)}
          </div>
        </>
      )}
    </main>
  );
}

function PostRow({ post, imgSrc }) {
  const [open, setOpen] = useState(false);
  const long = (post.caption || '').length > 220;
  return (
    <article className="post">
      <div className="thumbs">
        {post.images?.length
          ? post.images.map((img) => <img key={img.id} src={imgSrc(img.id)} alt={img.name} title={img.name} loading="lazy" />)
          : <div className="empty">No image</div>}
      </div>
      <div style={{ minWidth: 0 }}>
        <div className="when">{post.whenLabel || 'No date/time'}</div>
        <div className="meta">
          Row {post.row}
          {post.images?.length ? ` · ${post.images.map((i) => i.name).join(', ')}` : ''}
        </div>
        <div className={`caption ${long && !open ? 'clamped' : ''}`}>{post.caption}</div>
        {long && <button className="more" onClick={() => setOpen(!open)}>{open ? 'Show less' : 'Show more'}</button>}
        {post.problems?.length > 0 && <div className="problems">{post.problems.join(' · ')}</div>}
      </div>
      <div className="status">
        <span className={`chip ${post.status}`} title={STATUS[post.status]?.label}>
          {STATUS[post.status]?.short || post.status}
        </span>
      </div>
    </article>
  );
}
