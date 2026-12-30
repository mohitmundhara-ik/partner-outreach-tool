/**
 * Handshake by IK Team: backend for the web app.
 *
 * Paste into Extensions > Apps Script of your outreach Google Sheet, then
 * Deploy > New deployment > Web app (Execute as: Me; Who has access: Anyone, or
 * Anyone within your company if your Workspace only allows that).
 * Set TOKEN below to a long random secret (same value as APPS_SCRIPT_TOKEN in Vercel).
 * After pasting a new version: Save, run "authorize" once, then Deploy > Manage deployments > Edit > New version.
 *
 * v13 (30 Dec 2026): Gmail and Calendar are disconnected at IK's request. This script only reads and
 * writes this spreadsheet. It cannot read, send or draft any email or touch any calendar.
 * Columns are found by their header names. Missing tracking columns are added at the far right.
 */

var TOKEN = 'PASTE_YOUR_TOKEN_HERE';
// Shared calendars to read for partner calls, besides your own, e.g. ['someone@yourcompany.com'].
// Each must be shared with the account this script runs as; ones that aren't are skipped.
var TAB = 'Emails';
var MASTER_TAB = 'Master email';
var TARGETS_TAB = 'Targets';
var LABEL = 'Partnership Outreach'; // Gmail label put on every outreach thread
var SUBJECT_TAIL = 'Interview Kickstart: A Partnership Idea'; // every outreach subject ends with this
var FOLLOW_UP_DAYS = 5;          // first follow-up due this many days after the first email
var SECOND_FOLLOW_UP_DAYS = 7;   // second follow-up due this many days after the first follow-up
var MAX_FOLLOW_UPS = 2;
var DEFAULT_CAP = 30;            // emails a day sent from the app (first emails + follow-ups)
var BOLD_WORDS = ['Interview Kickstart', '30-minute'];
var IK_URL = 'https://interviewkickstart.com/in';
var LINKS = { 'Interview Kickstart': IK_URL }; // bold words that are also links (UTM tags are added per partner)
var UTM = 'utm_source=partner_outreach&utm_medium=email&utm_campaign=ik_partnerships';

/** "Acme Labs" -> "acme-labs" (used as utm_content so each partner's clicks are separate). */
function slug_(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }

/** The IK link with tracking: same base for everyone, utm_content = the partner. */
function ikUrl_(company) {
  var s = slug_(company);
  return IK_URL + '?' + UTM + (s ? '&utm_content=' + s : '');
}
var DEFAULT_STATUSES = ['Not sent', 'Sent', 'Replied', 'Call booked', 'Declined', 'Skip'];

/* Canonical field -> test on the lower-cased header. First matching header wins. */
var MATCH = {
  company: function (h) { return h === 'company' || h === 'company name' || h === 'partner'; },
  segment: function (h) { return h === 'segment'; },
  companyType: function (h) { return h.indexOf('company type') === 0 || h === 'type' || h === 'category'; },
  status: function (h) { return h.indexOf('status') === 0; },
  sentOn: function (h) { return h.indexOf('sent on') === 0 || h.indexOf('sent date') === 0 || h === 'date sent'; },
  to: function (h) { return h.indexOf('to email') === 0 || h === 'to' || h === 'email'; },
  how: function (h) { return h.indexOf('how to reach') === 0; },
  cc: function (h) { return h.indexOf('cc') === 0; },
  audience: function (h) { return h.indexOf('audience') === 0; },
  subject: function (h) { return h.indexOf('subject') === 0; },
  body: function (h) { return h.indexOf('email body') === 0 || h === 'body'; },
  form: function (h) { return h.indexOf('form link') === 0; },
  route: function (h) { return h.indexOf('route') === 0; },
  source: function (h) { return h.indexOf('contact source') === 0; },
  suggested: function (h) { return h.indexOf('suggested contact') === 0; },
  initiative: function (h) { return h.indexOf('initiative used') === 0 || h === 'initiative'; },
  initiativeSource: function (h) { return h.indexOf('initiative source') === 0; },
  verification: function (h) { return h.indexOf('verification') === 0; },
  overlap: function (h) { return h.indexOf('overlap') >= 0; },
  notes: function (h) { return h.indexOf('notes') === 0; },
  reply: function (h) { return h === 'reply' || h.indexOf('reply (') === 0 || h === 'reply notes'; },
  next: function (h) { return h.indexOf('next step') === 0; },
  draftedOn: function (h) { return h === 'drafted on'; },
  followUp: function (h) { return h.indexOf('follow-up due') === 0 || h.indexOf('follow up due') === 0; },
  repliedOn: function (h) { return h === 'replied on'; },
  meetingOn: function (h) { return h === 'call booked on' || h === 'call on'; },
  updated: function (h) { return h === 'last updated'; },
  followUps: function (h) { return h === 'follow-ups sent'; },
  lastFollowUp: function (h) { return h === 'last follow-up on'; },
  bouncedOn: function (h) { return h === 'bounced on'; },
  replyType: function (h) { return h === 'reply type'; },
  threadId: function (h) { return h === 'gmail thread'; },
  deal: function (h) { return h === 'partnership stage'; },
  link: function (h) { return h === 'tracking link'; },
  leads: function (h) { return h === 'leads'; },
  enrolments: function (h) { return h === 'enrolments' || h === 'enrollments'; },
  contacts: function (h) { return h === 'other contacts'; },
  replyDraft: function (h) { return h === 'reply draft'; },
  replyDraftOn: function (h) { return h === 'reply draft on'; },
  lastReplySent: function (h) { return h === 'last reply sent'; },
  website: function (h) { return h === 'website' || h.indexOf('website (') === 0 || h === 'company website'; }
};
var EXTRA = {
  draftedOn: 'Drafted on', followUp: 'Follow-up due', repliedOn: 'Replied on', meetingOn: 'Call booked on', updated: 'Last updated',
  followUps: 'Follow-ups sent', lastFollowUp: 'Last follow-up on', bouncedOn: 'Bounced on', replyType: 'Reply type', threadId: 'Gmail thread',
  deal: 'Partnership stage', link: 'Tracking link', leads: 'Leads', enrolments: 'Enrolments', contacts: 'Other contacts',
  replyDraft: 'Reply draft', lastReplySent: 'Last reply sent', website: 'Website', replyDraftOn: 'Reply draft on'
};

var TARGET_MATCH = {
  company: function (h) { return h === 'company'; },
  segment: function (h) { return h === 'segment'; },
  type: function (h) { return h.indexOf('type') === 0; },
  audience: function (h) { return h.indexOf('audience') === 0; },
  size: function (h) { return h.indexOf('reach') === 0 || h.indexOf('size') === 0; },
  city: function (h) { return h.indexOf('city') === 0 || h.indexOf('location') === 0; },
  website: function (h) { return h.indexOf('website') === 0 || h === 'url'; },
  why: function (h) { return h.indexOf('why') === 0; },
  tstatus: function (h) { return h.indexOf('status') === 0; },
  added: function (h) { return h.indexOf('added') === 0; }
};

/* ---------------- HTTP ---------------- */

function doPost(e) {
  return json_(run_(e && e.postData ? e.postData.contents : '{}'));
}

/**
 * GET is used by the web app from your browser (JSONP), because your Google Workspace only allows
 * "Anyone within Interview Kickstart". Your browser's Google sign-in proves you are in the company,
 * and the secret token is still checked on every call.
 */
function doGet(e) {
  var p = (e && e.parameter) || {};
  if (!p.cb) return ContentService.createTextOutput('Handshake backend is running.');
  var cb = String(p.cb).replace(/[^\w$]/g, '');
  var out = run_(p.q || '{}');
  return ContentService.createTextOutput(cb + '(' + JSON.stringify(out) + ');')
    .setMimeType(ContentService.MimeType.JAVASCRIPT);
}

function run_(contents) {
  try {
    var req = JSON.parse(contents || '{}');
    if (req.token !== TOKEN) throw new Error('Unauthorized');
    // Reading the sheet never waits for a running Sync; only changes take the lock.
    if (req.action === 'list') return { ok: true, data: handle_(req) };
    var lock = LockService.getDocumentLock();
    lock.waitLock(30000);
    try { return { ok: true, data: handle_(req) }; } finally { lock.releaseLock(); }
  } catch (err) {
    return { ok: false, error: String(err && err.message || err) };
  }
}

function json_(out) {
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function handle_(req) {
  switch (req.action) {
    case 'list': return list_();
    case 'update': return update_(Number(req.row), req.fields || {});
    case 'add': return add_(req.fields || {});
    case 'draft': case 'send': case 'followup': case 'reply': case 'thread': case 'meet': case 'sync':
      throw new Error(GMAIL_OFF);
    case 'settings': return settings_(req.set || null);
    case 'saveTemplate': return saveTemplate_(req.which, String(req.text || ''));
    case 'target': return updateTarget_(Number(req.row), req.fields || {});
    case 'addTarget': return addTarget_(req.fields || {});
    default: throw new Error('Unknown action: ' + req.action);
  }
}

/* ---------------- Sheet helpers ---------------- */

function sh_() {
  var sh = SpreadsheetApp.getActive().getSheetByName(TAB);
  if (!sh) throw new Error('Tab "' + TAB + '" not found');
  return sh;
}

function tz_() { return SpreadsheetApp.getActive().getSpreadsheetTimeZone(); }
function fmt_(d) { return Utilities.formatDate(d, tz_(), 'yyyy-MM-dd'); }
function today_() { return fmt_(new Date()); }
function plusDays_(ymd, n) {
  var p = ymd.split('-').map(Number);
  return fmt_(new Date(p[0], p[1] - 1, p[2] + n, 12));
}

/** Returns {head, map: canonical -> column index (0-based), width}. Adds missing tracking columns. */
function layout_(sh) {
  var lastCol = Math.max(sh.getLastColumn(), 1);
  var head = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h).trim(); });
  while (head.length && !head[head.length - 1]) head.pop();
  var map = mapHeaders_(head, MATCH);
  var missing = Object.keys(EXTRA).filter(function (k) { return map[k] == null; });
  if (missing.length) {
    var start = head.length + 1;
    if (sh.getMaxColumns() < start + missing.length - 1) sh.insertColumnsAfter(sh.getMaxColumns(), start + missing.length - 1 - sh.getMaxColumns());
    sh.getRange(1, start, 1, missing.length).setValues([missing.map(function (k) { return EXTRA[k]; })]);
    sh.getRange(1, 1).copyFormatToRange(sh, start, start + missing.length - 1, 1, 1);
    missing.forEach(function (k, i) { head.push(EXTRA[k]); map[k] = start - 1 + i; });
  }
  if (map.company == null) throw new Error('No "Company" column found in row 1 of ' + TAB);
  return { head: head, map: map, width: head.length };
}

function mapHeaders_(head, match) {
  var map = {};
  head.forEach(function (h, i) {
    var l = h.toLowerCase();
    Object.keys(match).forEach(function (k) { if (map[k] == null && l && match[k](l)) map[k] = i; });
  });
  return map;
}

function cell_(v) {
  if (v instanceof Date) return fmt_(v);
  return v == null ? '' : String(v);
}

function toObj_(L, vals, r) {
  var o = { _row: r };
  Object.keys(L.map).forEach(function (k) { o[k] = cell_(vals[L.map[k]]); });
  return o;
}

function readRow_(sh, L, r) {
  return toObj_(L, sh.getRange(r, 1, 1, L.width).getValues()[0], r);
}

function statuses_(sh, L) {
  if (L.map.status == null) return DEFAULT_STATUSES;
  try {
    var dv = sh.getRange(2, L.map.status + 1).getDataValidation();
    if (dv && dv.getCriteriaType() === SpreadsheetApp.DataValidationCriteria.VALUE_IN_LIST) {
      var v = dv.getCriteriaValues()[0];
      if (v && v.length) return v.map(String);
    }
  } catch (err) {}
  return DEFAULT_STATUSES;
}

/* status helpers (work with whatever words your dropdown uses) */
function statusOf_(list, re, fallback) {
  for (var i = 0; i < list.length; i++) if (re.test(list[i])) return list[i];
  return fallback;
}
function S_(list) {
  return {
    fresh: statusOf_(list, /not\s*sent|^new|to do|pending/i, list[0]),
    sent: statusOf_(list, /^sent|contacted|emailed/i, 'Sent'),
    replied: statusOf_(list, /repl/i, 'Replied'),
    call: statusOf_(list, /call|meeting/i, 'Call booked')
  };
}

/* ---------------- Templates and settings ---------------- */

function master_() { return SpreadsheetApp.getActive().getSheetByName(MASTER_TAB); }

/** Master email tab: A1 subject, A3 first email, A6 follow-up 1, A9 follow-up 2 (labels in A5 and A8),
 *  Drafts for review, never used for sending: new first email A12, follow-up 1 A15, follow-up 2 A18 (labels above each). */
function template_() {
  var m = master_();
  if (!m) return null;
  return {
    subject: String(m.getRange('A1').getValue()).replace(/^Subject:\s*/, ''),
    body: String(m.getRange('A3').getValue()),
    followUp1: String(m.getRange('A6').getValue() || ''),
    followUp2: String(m.getRange('A9').getValue() || ''),
    firstDraft: String(m.getRange('A12').getValue() || ''),
    followUp1Draft: String(m.getRange('A15').getValue() || ''),
    followUp2Draft: String(m.getRange('A18').getValue() || '')
  };
}

function saveTemplate_(which, text) {
  var m = master_();
  if (!m) throw new Error('Tab "' + MASTER_TAB + '" not found');
  if (which === 'f1') { m.getRange('A5').setValue('Follow-up 1 (sent as a reply in the same thread)'); m.getRange('A6').setValue(text); }
  else if (which === 'f2') { m.getRange('A8').setValue('Follow-up 2 (sent as a reply in the same thread)'); m.getRange('A9').setValue(text); }
  else if (which === 'draft') { m.getRange('A11').setValue('New first email (DRAFT, not in use yet. The email in A3 is still the one that gets sent)'); m.getRange('A12').setValue(text); }
  else if (which === 'd1') { m.getRange('A14').setValue('New follow-up 1 (DRAFT, not in use yet)'); m.getRange('A15').setValue(text); }
  else if (which === 'd2') { m.getRange('A17').setValue('New follow-up 2 (DRAFT, not in use yet)'); m.getRange('A18').setValue(text); }
  else throw new Error('Only follow-ups and the draft can be changed from the app. The first email in use is edited in the sheet.');
  return template_();
}

function props_() { return PropertiesService.getScriptProperties(); }

function settings_(set) {
  var P = props_();
  if (set) {
    ['cap', 'hubUrl', 'linkBase', 'goal'].forEach(function (k) { if (set[k] != null) P.setProperty(k, String(set[k])); });
    ['syncOn', 'briefOn'].forEach(function (k) { if (set[k] != null) P.setProperty(k, set[k] ? '1' : ''); });
    installTriggers_();
  }
  return {
    cap: Number(P.getProperty('cap')) || DEFAULT_CAP,
    sentToday: Number(P.getProperty('sent:' + today_())) || 0,
    hubUrl: P.getProperty('hubUrl') || '',
    linkBase: P.getProperty('linkBase') || 'https://interviewkickstart.com/in',
    goal: Number(P.getProperty('goal')) || 10,
    syncOn: false,
    briefOn: false,
    gmail: false,
    lastAutoSync: P.getProperty('lastAutoSync') || '',
    me: Session.getEffectiveUser().getEmail()
  };
}

function installTriggers_() {
  var P = props_();
  ScriptApp.getProjectTriggers().forEach(function (t) {
    var f = t.getHandlerFunction();
    if (f === 'autoSync' || f === 'morningBrief') ScriptApp.deleteTrigger(t);
  });
  // v13: Gmail is disconnected, so no sync or brief triggers are ever created.
}

/* ---------------- Rows ---------------- */

function list_() {
  var sh = sh_(), L = layout_(sh), n = sh.getLastRow();
  var rows = [];
  if (n >= 2) {
    sh.getRange(2, 1, n - 1, L.width).getValues().forEach(function (v, i) {
      if (!String(v[L.map.company]).trim()) return;
      rows.push(toObj_(L, v, i + 2));
    });
  }
  return {
    fields: Object.keys(L.map), rows: rows, statuses: statuses_(sh, L), template: template_(), today: today_(),
    settings: settings_(null), targets: targets_()
  };
}

/** Writes fields (canonical keys); stamps dates when Status changes. */
function update_(r, fields) {
  var sh = sh_(), L = layout_(sh);
  if (!(r >= 2 && r <= sh.getLastRow())) throw new Error('Bad row ' + r);
  var before = readRow_(sh, L, r);
  var S = S_(statuses_(sh, L));
  var t = today_();
  var next = {};
  Object.keys(fields).forEach(function (k) { if (L.map[k] != null) next[k] = String(fields[k]); });
  var status = next.status != null ? next.status : before.status;
  if (next.status != null && next.status !== before.status) {
    if (status === S.sent) {
      if (!before.sentOn && !next.sentOn) next.sentOn = t;
      if (!before.followUp && next.followUp == null) next.followUp = plusDays_(next.sentOn || before.sentOn || t, FOLLOW_UP_DAYS);
    } else if (status === S.replied) {
      if (!before.repliedOn && !next.repliedOn) next.repliedOn = t;
      next.followUp = '';
    } else if (status === S.call) {
      if (!before.meetingOn && !next.meetingOn) next.meetingOn = t;
      next.followUp = '';
    } else if (status !== S.fresh) {
      next.followUp = '';
    }
  }
  next.updated = t;
  Object.keys(next).forEach(function (k) {
    if (L.map[k] != null) sh.getRange(r, L.map[k] + 1).setValue(next[k]);
  });
  return readRow_(sh, L, r);
}

function add_(fields) {
  var sh = sh_(), L = layout_(sh);
  if (!String(fields.company || '').trim()) throw new Error('Company is required');
  var r = sh.getLastRow() + 1;
  if (r > 2) {
    var src = sh.getRange(r - 1, 1, 1, L.width), dst = sh.getRange(r, 1, 1, L.width);
    src.copyTo(dst, SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);
    src.copyTo(dst, SpreadsheetApp.CopyPasteType.PASTE_DATA_VALIDATION, false);
  }
  var row = [];
  for (var i = 0; i < L.width; i++) row.push('');
  Object.keys(fields).forEach(function (k) { if (L.map[k] != null) row[L.map[k]] = String(fields[k]); });
  if (L.map.status != null && !row[L.map.status]) row[L.map.status] = S_(statuses_(sh, L)).fresh;
  row[L.map.updated] = today_();
  sh.getRange(r, 1, 1, L.width).setValues([row]);
  return readRow_(sh, L, r);
}

/* ---------------- Gmail ---------------- */


function esc_(s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

function toHtml_(text, company) {
  var html = esc_(text);
  BOLD_WORDS.forEach(function (w) {
    var b = '<b>' + esc_(w) + '</b>';
    var href = LINKS[w] === IK_URL ? ikUrl_(company) : LINKS[w];
    html = html.split(esc_(w)).join(href ? '<a href="' + href.replace(/&/g, '&amp;') + '">' + b + '</a>' : b);
  });
  html = html.replace(/(^|\n)\u2022 ([^:\n<]{1,60}:)/g, '$1\u2022 <b>$2</b>'); // bold lead-in on bullet lines
  return '<div>' + html.replace(/\r?\n/g, '<br>') + '</div>';
}

/* ---------------- Targets library ---------------- */

function targetsSheet_() { return SpreadsheetApp.getActive().getSheetByName(TARGETS_TAB); }

function targets_() {
  var sh = targetsSheet_();
  if (!sh || sh.getLastRow() < 2) return [];
  var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim(); });
  var map = mapHeaders_(head, TARGET_MATCH);
  return sh.getRange(2, 1, sh.getLastRow() - 1, head.length).getValues().map(function (v, i) {
    var o = { _row: i + 2 };
    Object.keys(map).forEach(function (k) { o[k] = cell_(v[map[k]]); });
    return o;
  }).filter(function (o) { return o.company; });
}

function targetLayout_() {
  var sh = targetsSheet_();
  if (!sh) {
    sh = SpreadsheetApp.getActive().insertSheet(TARGETS_TAB);
    sh.getRange(1, 1, 1, 10).setValues([['Company', 'Segment', 'Type', 'Audience', 'Reach', 'City', 'Website', 'Why it fits', 'Status', 'Added on']]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim(); });
  return { sh: sh, map: mapHeaders_(head, TARGET_MATCH), width: head.length };
}

function updateTarget_(r, fields) {
  var T = targetLayout_();
  if (!(r >= 2 && r <= T.sh.getLastRow())) throw new Error('Bad target row ' + r);
  Object.keys(fields).forEach(function (k) { if (T.map[k] != null) T.sh.getRange(r, T.map[k] + 1).setValue(String(fields[k])); });
  return targets_();
}

function addTarget_(fields) {
  var T = targetLayout_();
  if (!String(fields.company || '').trim()) throw new Error('Company is required');
  var row = [];
  for (var i = 0; i < T.width; i++) row.push('');
  Object.keys(fields).forEach(function (k) { if (T.map[k] != null) row[T.map[k]] = String(fields[k]); });
  if (T.map.tstatus != null && !row[T.map.tstatus]) row[T.map.tstatus] = 'New';
  T.sh.appendRow(row);
  return targets_();
}

/* ---------------- Scheduled jobs (turned on from the app's Settings) ---------------- */

/** Emails you (only you) a short brief for the day. */
/** Run once from the editor after pasting a new version, to approve Gmail, Calendar, Sheet and trigger access. */
/**
 * One-time tidy-up: puts the same UTM link on every "Interview Kickstart" hyperlink already in the sheet
 * (email body cells on the Emails tab, and the Master email tab). Safe to run again. Bold and other formatting stay.
 */
function tagSheetLinks() {
  var sh = sh_(), L = layout_(sh), n = 0;
  if (L.map.body != null && sh.getLastRow() > 1) {
    var rows = sh.getLastRow() - 1;
    var names = sh.getRange(2, L.map.company + 1, rows, 1).getValues();
    var rng = sh.getRange(2, L.map.body + 1, rows, 1);
    var rich = rng.getRichTextValues();
    var out = rich.map(function (r, i) { var x = retag_(r[0], names[i][0]); if (x.changed) n++; return [x.value]; });
    if (n) rng.setRichTextValues(out);
  }
  var m = master_();
  if (m) {
    var mr = m.getDataRange(), mrich = mr.getRichTextValues(), mc = 0;
    var mout = mrich.map(function (row) { return row.map(function (v) { var x = retag_(v, ''); if (x.changed) mc++; return x.value; }); });
    if (mc) mr.setRichTextValues(mout);
    n += mc;
  }
  Logger.log('Updated ' + n + ' cells with the tracked IK link');
  return n;
}

function retag_(rt, company) {
  if (!rt) return { value: rt, changed: false };
  var b = rt.copy(), changed = false;
  rt.getRuns().forEach(function (run) {
    var url = run.getLinkUrl();
    if (url && /interviewkickstart\.com/i.test(url)) {
      var want = company ? ikUrl_(company) : IK_URL + '?' + UTM;
      if (url !== want) { b.setLinkUrl(run.getStartIndex(), run.getEndIndex(), want); changed = true; }
    }
  });
  return { value: changed ? b.build() : rt, changed: changed };
}

/* ---------------- v13: Gmail and Calendar disconnected ---------------- */
// IK, 30 Dec 2026: removed all Gmail and Calendar access. This script now only reads and writes the sheet.
// Sending, replies, follow-ups, Email trail, Sync, Book call and the morning brief are switched off.
var GMAIL_OFF = 'Gmail is disconnected from Handshake. Send, reply and follow up from Gmail directly, then update the row here.';

// Run once from the editor after pasting v13: deletes any old Sync / brief triggers.
function removeOldTriggers() {
  var n = 0;
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); n++; });
  Logger.log('Deleted ' + n + ' triggers');
}
function autoSync() {}
function morningBrief() {}
function authorize() {
  SpreadsheetApp.getActive().getName();
  Logger.log('Authorized as ' + Session.getEffectiveUser().getEmail() + ' (sheet only)');
}

