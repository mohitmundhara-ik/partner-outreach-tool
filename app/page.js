'use client';
import { useEffect, useState, useCallback, useRef } from 'react';
import { F, DEFAULT_STATUSES, addDays, prettyDate, fillTemplate } from '@/lib/fields';
import { segmentOf } from '@/lib/segments';
import { Icon, Mark, isReady } from './ui/common';
import Overview from './ui/Overview';
import Ecosystem from './ui/Ecosystem';
import Audience from './ui/Audience';
import Pipeline from './ui/Pipeline';
import Partners from './ui/Partners';
import Editor, { ConfirmSend } from './ui/Editor';
import AddPartner from './ui/AddPartner';
import Results from './ui/Results';
import Targets from './ui/Targets';
import Settings from './ui/Settings';
import Templates from './ui/Templates';
import { FollowUpModal, ReplyModal, MeetModal, BulkSendModal } from './ui/Modals';

let cfgPromise;
function getCfg() {
  cfgPromise ||= fetch('/api/config').then((r) => {
    if (r.status === 401) { window.location.href = '/login'; throw new Error('Please sign in'); }
    return r.json();
  });
  return cfgPromise;
}

const NO_GOOGLE = 'Could not reach your Google Sheet. Make sure this browser is signed in to your interviewkickstart.com Google account and that you have edit access to the sheet. First time here? Allow Handshake once, then reload.';

// Calls the Apps Script straight from the browser (JSONP), so your company Google sign-in is used.
function jsonp(url, payload, ms = 45000, slowMsg = NO_GOOGLE) {
  return new Promise((resolve, reject) => {
    const cb = '__ik' + Date.now() + Math.random().toString(36).slice(2);
    const s = document.createElement('script');
    const done = () => { clearTimeout(timer); delete window[cb]; s.remove(); };
    const timer = setTimeout(() => { done(); reject(new Error(slowMsg)); }, ms);
    window[cb] = (d) => { done(); d && d.ok ? resolve(d.data) : reject(new Error((d && d.error) || 'Backend error')); };
    s.onerror = () => { done(); reject(new Error(NO_GOOGLE)); };
    s.src = url + (url.includes('?') ? '&' : '?') + 'cb=' + cb + '&q=' + encodeURIComponent(JSON.stringify(payload));
    document.body.appendChild(s);
  });
}

const SYNC_SLOW = 'Sync is still running in the background. Reload the page in a minute or two to see the updates.';

async function api(action, payload = {}) {
  const cfg = await getCfg();
  // Sync reads Gmail and Calendar for every open row, so it gets up to 5.5 minutes instead of 45 seconds.
  if (cfg.browser) return action === 'sync'
    ? jsonp(cfg.url, { token: cfg.token, action, ...payload }, 330000, SYNC_SLOW)
    : jsonp(cfg.url, { token: cfg.token, action, ...payload });
  const r = await fetch('/api/sheet', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ...payload }) });
  if (r.status === 401) { window.location.href = '/login'; throw new Error('Please sign in'); }
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || 'Something went wrong');
  return j.data;
}


const NAV = [
  ['overview', 'Command center'],
  ['ecosystem', 'Ecosystem'],
  ['audience', 'Audience map'],
  ['pipeline', 'Pipeline'],
  ['partners', 'All partners'],
  ['targets', 'Targets library'],
  ['results', 'Results'],
  ['templates', 'Email templates'],
  ['settings', 'Settings'],
  ['add', 'Add partner'],
];

// The last partner list is kept in this browser so the hub opens instantly; it then refreshes from the sheet.
const CACHE_KEY = 'handshake:list:v1';
const readCache = () => { try { return JSON.parse(window.localStorage.getItem(CACHE_KEY) || 'null'); } catch { return null; } };
const writeCache = (d) => { try { if (d && !d.demo) window.localStorage.setItem(CACHE_KEY, JSON.stringify(d)); } catch {} };

const timeNow = () => new Date().toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

export default function App() {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [toast, setToast] = useState(null);
  const [view, setView] = useState('overview');
  const [seg, setSeg] = useState(null);
  const [preset, setPreset] = useState(null);
  const [openRow, setOpenRowRaw] = useState(null);
  const [navList, setNavList] = useState(null); // { ids, label } the list Previous/Next walks through
  const [bulk, setBulk] = useState(null); // rows picked for "Send selected"
  const [confirm, setConfirm] = useState(null);
  const [fu, setFu] = useState(null);
  const [rp, setRp] = useState(null);
  const [meet, setMeet] = useState(null);
  const [busy, setBusy] = useState('');
  const [synced, setSynced] = useState('');
  const [sheetUrl, setSheetUrl] = useState('');
  const [me, setMe] = useState({ user: '', canSignOut: false });
  const [backendUrl, setBackendUrl] = useState('');
  useEffect(() => { getCfg().then((c) => { setSheetUrl(c.sheetUrl || ''); setMe({ user: c.user || '', canSignOut: !!c.canSignOut }); setBackendUrl(c.browser ? c.url : ''); }).catch(() => {}); }, []);
  const signOut = async () => { await fetch('/api/logout', { method: 'POST' }).catch(() => {}); window.location.href = '/login'; };
  const [navOpen, setNavOpen] = useState(false);

  const flash = (m, tone = '') => { setToast({ m, tone }); setTimeout(() => setToast(null), 5000); };

  const [fresh, setFresh] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(async () => {
    setRefreshing(true);
    try { setData(await api('list')); setErr(''); setFresh(true); setSynced(timeNow()); } catch (e) { setErr(e.message); }
    setRefreshing(false);
  }, []);
  useEffect(() => { const c = readCache(); if (c?.rows) setData(c); load(); }, [load]);
  // Keep the browser copy current (after the first real load, so a cached copy never overwrites itself).
  useEffect(() => { if (fresh && data) { const t = setTimeout(() => writeCache(data), 400); return () => clearTimeout(t); } }, [data, fresh]);

  // Conversations already opened this session show at once, then refresh from Gmail.
  const threads = useRef(new Map());
  const loadThread = useCallback(async (row) => { const d = await api('thread', { row }); threads.current.set(row, d); return d; }, []);
  const peekThread = useCallback((row) => threads.current.get(row), []);

  const go = (v, opts = {}) => {
    setView(v); setNavOpen(false);
    if (v === 'ecosystem') setSeg(opts.seg || null);
    if (v === 'partners') setPreset({ ...opts, t: Date.now() });
    window.scrollTo?.(0, 0);
  };

  // Open a partner. `ids` is the list Previous/Next walks; without it we use the partner's own group.
  const setOpenRow = (id, ids, label) => {
    setOpenRowRaw(id);
    if (id == null) return;
    if (ids && ids.includes(id)) { setNavList({ ids, label }); return; }
    setNavList((cur) => {
      if (cur && cur.ids.includes(id)) return cur;
      const rows = data?.rows || [];
      const r = rows.find((x) => x._row === id);
      if (r && isReady(r)) return { ids: rows.filter(isReady).map((x) => x._row), label: 'ready to send' };
      return { ids: rows.map((x) => x._row), label: '' };
    });
  };

  const replaceRow = (row) => setData((d) => ({ ...d, rows: d.rows.map((r) => (r._row === row._row ? row : r)) }));

  async function save(row, fields, msg = 'Saved to the sheet') {
    setBusy('save');
    try { replaceRow(await api('update', { row, fields })); flash(msg); } catch (e) { flash(e.message, 'bad'); }
    setBusy('');
  }

  async function draft(row, fields) {
    setBusy('draft');
    try {
      if (fields && Object.keys(fields).length) replaceRow(await api('update', { row, fields }));
      replaceRow(await api('draft', { row }));
      flash(data?.demo ? 'Demo mode: no real draft was created' : 'Draft saved in Gmail > Drafts');
    } catch (e) { flash(e.message, 'bad'); }
    setBusy('');
  }

  async function askSend(row, fields) {
    setBusy('save');
    try {
      let r = data.rows.find((x) => x._row === row);
      if (fields && Object.keys(fields).length) { r = await api('update', { row, fields }); replaceRow(r); }
      setConfirm(r);
    } catch (e) { flash(e.message, 'bad'); }
    setBusy('');
  }

  async function send() {
    const r = confirm;
    setBusy('send');
    try {
      const out = await api('send', { row: r._row });
      replaceRow(out);
      patchSettings({ sentToday: (data.settings?.sentToday || 0) + 1 });
      setConfirm(null);
      const ids = navList?.ids || [], i = ids.indexOf(r._row);
      const nextId = i >= 0 ? ids.slice(i + 1).find((id) => { const x = data.rows.find((y) => y._row === id); return x && isReady(x); }) : null;
      if (openRow === r._row && nextId) setOpenRowRaw(nextId);
      flash(data?.demo
        ? 'Demo mode: nothing was sent, the row was marked Sent'
        : `Sent to ${r[F.company]}${out._sentFrom === 'draft' ? ' (your Gmail draft)' : ''}. Marked Sent, follow-up ${prettyDate(out[F.followUp] || addDays(data.today, 5))}.`, 'good');
    } catch (e) { flash(e.message, 'bad'); }
    setBusy('');
  }

  const patchSettings = (st) => setData((d) => ({ ...d, settings: { ...(d.settings || {}), ...st } }));

  async function followUp(text) {
    const r = data.rows.find((x) => x._row === fu.row);
    setBusy('followup');
    try {
      const out = await api('followup', { row: r._row, text });
      replaceRow(out);
      patchSettings({ sentToday: (data.settings?.sentToday || 0) + 1 });
      setFu(null);
      flash(data?.demo ? 'Demo mode: nothing was sent, the row was updated' : `Follow-up ${fu.n} sent to ${r[F.company]}${out._inThread ? ' in the same thread' : ''}`, 'good');
    } catch (e) { flash(e.message, 'bad'); }
    setBusy('');
  }

  async function reply(text, mode, id = rp) {
    const r = data.rows.find((x) => x._row === id);
    setBusy(mode);
    try {
      const out = await api('reply', { row: r._row, text, mode });
      replaceRow(out);
      if (mode === 'send') patchSettings({ sentToday: (data.settings?.sentToday || 0) + 1 });
      setRp(null);
      const to = (out._reply?.to || []).join(', ');
      flash(data?.demo ? 'Demo mode: nothing was sent, the row was updated'
        : mode === 'send' ? `Reply sent to ${to || r[F.company]} in the same thread` : `Reply saved as a Gmail draft in the ${r[F.company]} thread`, 'good');
    } catch (e) { flash(e.message, 'bad'); }
    setBusy('');
  }

  // One send for the bulk modal: returns the updated row or throws.
  async function sendOne(id) {
    const out = await api('send', { row: id });
    replaceRow(out);
    patchSettings({ sentToday: (data.settings?.sentToday || 0) + 1 });
    return out;
  }

  async function book(payload) {
    const r = data.rows.find((x) => x._row === meet);
    setBusy('meet');
    try {
      replaceRow(await api('meet', { row: r._row, ...payload }));
      setMeet(null);
      flash(data?.demo ? 'Demo mode: no event created, the row was marked Call booked' : `Call booked with ${r[F.company]}. It is in your Google Calendar.`, 'good');
    } catch (e) { flash(e.message, 'bad'); }
    setBusy('');
  }

  async function saveSettings(set) {
    setBusy('settings');
    try { const st = await api('settings', { set }); patchSettings(st); flash('Settings saved', 'good'); } catch (e) { flash(e.message, 'bad'); }
    setBusy('');
  }

  async function saveTemplate(which, text) {
    setBusy('template');
    try { const t = await api('saveTemplate', { which, text }); setData((d) => ({ ...d, template: t })); flash(['draft', 'd1', 'd2'].includes(which) ? 'Draft saved to the Master email tab. It is not used for sending.' : 'Template saved to the Master email tab', 'good'); } catch (e) { flash(e.message, 'bad'); }
    setBusy('');
  }

  async function updateTarget(row, fields) {
    setBusy('target');
    try { const t = await api('target', { row, fields }); setData((d) => ({ ...d, targets: t })); } catch (e) { flash(e.message, 'bad'); }
    setBusy('');
  }

  async function addTarget(fields) {
    setBusy('target');
    try { const t = await api('addTarget', { fields }); setData((d) => ({ ...d, targets: t })); flash(fields.company + ' added to Targets', 'good'); } catch (e) { flash(e.message, 'bad'); }
    setBusy('');
  }

  async function promote(t) {
    setBusy('target');
    try {
      const mail = fillTemplate(data.template, { company: t.company, initiative: '', name: '' });
      const row = await api('add', { fields: {
        [F.company]: t.company, [F.companyType]: t.type || '', [F.website]: t.website || '', [F.audience]: t.audience || '', [F.notes]: [t.why, t.website, t.city].filter(Boolean).join(' · '),
        [F.subject]: mail.subject, [F.body]: mail.body, [F.route]: 'Direct email', [F.source]: 'Targets library',
      } });
      setData((d) => ({ ...d, rows: [...d.rows, row] }));
      const tl = await api('target', { row: t._row, fields: { tstatus: 'Added', added: data.today } });
      setData((d) => ({ ...d, targets: tl }));
      flash(`${t.company} added to your pipeline. Add the contact email and the initiative line.`, 'good');
      setOpenRow(row._row);
    } catch (e) { flash(e.message, 'bad'); }
    setBusy('');
  }

  async function sync() {
    setBusy('sync');
    try {
      const r = await api('sync');
      await load();
      flash(`Synced: ${r.sent} newly sent, ${r.replied} new replies${r.callList && r.callList.length ? `. Calls on your Calendar (${r.callList.length}): ${r.callList.join(', ')}` : (r.calls ? `, ${r.calls} calls found on your Calendar` : '')}${r.myReplies ? `, ${r.myReplies} of your replies from Gmail` : ''}${r.bounced ? `, ${r.bounced} bounced` : ''}${r.unmarked ? `, ${r.unmarked} rows set back to Sent (that "reply" came from our side)` : ''}${r.ooo ? `, ${r.ooo} out of office` : ''}${r.labelled ? `, ${r.labelled} threads labelled` : ''}${r.partial ? '. Some rows were left for the next sync (it runs every 15 minutes).' : ''}`, 'good');
    } catch (e) { flash(e.message, 'bad'); }
    setBusy('');
  }

  async function add(fields) {
    setBusy('add');
    try {
      const row = await api('add', { fields });
      setData((d) => ({ ...d, rows: [...d.rows, row] }));
      flash(fields[F.company] + ' added to the sheet', 'good');
      go('partners');
      setOpenRow(row._row);
    } catch (e) { flash(e.message, 'bad'); }
    setBusy('');
  }

  if (err && !data) return <main className="center-screen"><div className="card narrow"><h2>Can't reach the sheet</h2><p className="muted">{err}</p>{err === NO_GOOGLE && backendUrl && <p><a className="btn ghost" href={backendUrl} target="_blank" rel="noreferrer">Allow Handshake (first time only) ↗</a></p>}<button className="btn primary" onClick={load}>Try again</button></div></main>;
  if (!data) return <main className="center-screen"><div className="loader" /><p className="muted">Loading your partners…</p></main>;

  const open = data.rows.find((r) => r._row === openRow);
  const navIds = navList?.ids || [];
  const navPos = navIds.indexOf(openRow);
  const nav = open && navPos >= 0 ? {
    pos: navPos + 1, total: navIds.length, label: navList.label,
    prev: navPos > 0 ? () => setOpenRowRaw(navIds[navPos - 1]) : null,
    next: navPos < navIds.length - 1 ? () => setOpenRowRaw(navIds[navPos + 1]) : null,
  } : null;
  const pickSend = (ids) => setBulk(ids.map((id) => data.rows.find((r) => r._row === id)).filter((r) => r && isReady(r) && !r[F.bouncedOn]));
  const statuses = data.statuses?.length ? data.statuses : DEFAULT_STATUSES;
  const hasSegmentCol = (data.fields || []).includes('segment');
  const due = data.rows.filter((r) => r[F.followUp] && r[F.followUp] <= data.today && /^sent/i.test(r[F.status] || '')).length;

  return (
    <div className={'shell' + (navOpen ? ' nav-open' : '')}>
      <aside className="side">
        <div className="brand">
          <div className="logo"><Mark /></div>
          <div><b>Handshake</b><span>by IK Team</span></div>
        </div>
        <nav>
          {NAV.map(([k, l]) => (
            <button key={k} className={'nav' + (view === k ? ' on' : '')} onClick={() => go(k)}>
              <Icon name={k} /> <span>{l}</span>
              {k === 'overview' && due > 0 && <em className="badge">{due}</em>}
              {k === 'partners' && <em className="count">{data.rows.length}</em>}
            </button>
          ))}
        </nav>
        <div className="side-foot">
          <button className="btn sync" onClick={sync} disabled={!!busy}>
            <Icon name="sync" size={16} /> {busy === 'sync' ? 'Syncing…' : 'Sync now'}
          </button>
          <span>{refreshing ? <span className="refreshing"><span className="loader small" /> Refreshing from the sheet…</span> : err ? <span className="warn-text">{err}{err === NO_GOOGLE && backendUrl && <> <a href={backendUrl} target="_blank" rel="noreferrer">Allow Handshake ↗</a></>}</span> : <>{synced ? 'Last synced ' + synced : ''}{data.settings?.syncOn ? ' · auto every 15 min' : ''}</>}</span>
          {sheetUrl ? <a className="side-link" href={sheetUrl} target="_blank" rel="noreferrer">Open Google Sheet ↗</a> : <span>Google Sheet + Gmail</span>}
          {me.canSignOut && <span className="side-user">{me.user && <span>{me.user}</span>}<button onClick={signOut}>Sign out</button></span>}
        </div>
      </aside>
      <div className="scrim" onClick={() => setNavOpen(false)} />

      <main className="main">
        <header className="topbar">
          <button className="icon-btn menu" onClick={() => setNavOpen(true)} aria-label="Menu"><Icon name="menu" /></button>
          <div className="crumb">{NAV.find((n) => n[0] === view)?.[1]}</div>
          <span className="spacer" />
          {sheetUrl && <a className="btn ghost sheet-link" href={sheetUrl} target="_blank" rel="noreferrer"><Icon name="sheet" size={16} /> Open sheet</a>}
          <button className="btn ghost" onClick={() => go('add')}><Icon name="add" size={16} /> Add</button>
          <button className="btn sync-top" onClick={sync} disabled={!!busy}><Icon name="sync" size={16} /> {busy === 'sync' ? 'Syncing…' : 'Sync'}</button>
        </header>
        {data.demo && <div className="banner">Demo mode: made-up sample rows. Nothing is saved, drafted or sent.</div>}

        {view === 'overview' && <Overview data={data} go={go} onOpen={setOpenRow} onBulk={pickSend} />}
        {view === 'targets' && <Targets data={data} busy={busy === 'target'} go={go} onPromote={promote} onTarget={updateTarget} onAddTarget={addTarget} />}
        {view === 'results' && <Results data={data} onOpen={setOpenRow} />}
        {view === 'settings' && <Settings data={data} busy={!!busy} onSave={saveSettings} />}
        {view === 'templates' && <Templates data={data} busy={!!busy} onSaveTemplate={saveTemplate} />}
        {view === 'ecosystem' && <Ecosystem data={data} seg={seg} setSeg={setSeg} onOpen={setOpenRow} />}
        {view === 'audience' && <Audience data={data} go={go} onOpen={setOpenRow} />}
        {view === 'pipeline' && <Pipeline data={data} onOpen={setOpenRow} />}
        {view === 'partners' && <Partners data={data} statuses={statuses} sheetUrl={sheetUrl} preset={preset} onOpen={setOpenRow} onBulk={pickSend} onStatus={(row, s) => save(row, { [F.status]: s }, 'Status updated in the sheet')} />}
        {view === 'add' && <AddPartner template={data.template} types={[...new Set(data.rows.map((r) => r[F.companyType]).filter(Boolean))].sort()} onAdd={add} busy={busy === 'add'} />}
      </main>

      {open && <Editor key={[open._row, open[F.updated], open[F.status], open[F.followUps], open[F.followUp], open[F.deal], open[F.meetingOn], open[F.replyType], open[F.replyDraft], open[F.lastReplySent]].join(':')} row={open} statuses={statuses} today={data.today} busy={busy} hasSegmentCol={hasSegmentCol} linkBase={data.settings?.linkBase}
        loadThread={loadThread} peekThread={peekThread} onFollowUp={(n) => setFu({ row: open._row, n })} onReply={(text, mode) => reply(text, mode, open._row)} onMeet={() => setMeet(open._row)}
        nav={nav} onClose={() => setOpenRow(null)} onSave={(f) => save(open._row, f)} onDraft={(f) => draft(open._row, f)} onSend={(f) => askSend(open._row, f)} />}
      {fu && <FollowUpModal row={data.rows.find((x) => x._row === fu.row)} n={fu.n} template={data.template} today={data.today} busy={busy === 'followup' || busy === 'template'} onCancel={() => setFu(null)} onSend={followUp} onSaveTemplate={saveTemplate} />}
      {rp && <ReplyModal row={data.rows.find((x) => x._row === rp)} busy={['draft', 'send'].includes(busy) ? busy : ''} loadPreview={(row) => api('reply', { row, mode: 'preview' })} onCancel={() => setRp(null)} onReply={reply} />}
      {meet && <MeetModal row={data.rows.find((x) => x._row === meet)} busy={busy === 'meet'} onCancel={() => setMeet(null)} onBook={book} />}
      {confirm && <ConfirmSend row={confirm} busy={busy === 'send'} onCancel={() => setConfirm(null)} onConfirm={send} />}
      {bulk && <BulkSendModal rows={bulk} demo={data.demo} cap={data.settings?.cap || 30} used={data.settings?.sentToday || 0} onSendOne={sendOne} onClose={(n) => { setBulk(null); if (n) flash(`${n} email${n > 1 ? 's' : ''} sent and marked Sent in the sheet`, 'good'); }} />}
      {toast && <div className={'toast ' + toast.tone}>{toast.m}</div>}
    </div>
  );
}
