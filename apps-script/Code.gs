/**
 * Handshake by IK Team: backend for the web app. v14 (30 Dec 2026): each person uses their OWN Gmail.
 *
 * Paste into Extensions > Apps Script of the outreach Google Sheet, Save, then
 * Deploy > New deployment > Web app with
 *   Execute as:      User accessing the web app
 *   Who has access:  Anyone within Interview Kickstart
 * Whoever uses Handshake sends from, drafts in and syncs their own mailbox. Nobody can use anyone
 * else's inbox. Each person needs Editor access to this sheet, and opens the backend URL once in a
 * browser tab to allow it ("Review permissions").
 * Set TOKEN below to the same value as APPS_SCRIPT_TOKEN in Vercel.
 * After pasting a new version: Save, then Deploy > Manage deployments > Edit > New version.
 *
 * What it does with Gmail and Calendar (always in the mailbox of the person using it):
 *  - creates drafts, and reads outreach mail for Sync (sent emails, replies, bounces);
 *  - sends an email ONLY when you press "Send now" or "Send follow-up" in the app and confirm,
 *    one partner at a time, up to the daily cap;
 *  - puts the Gmail label "Partnership Outreach" on every outreach thread;
 *  - creates a Calendar event when you book a call from the app, and Sync reads your Calendar to spot
 *    calls booked with a partner (it only reads events, never changes them);
 *  - emails you a morning brief, if you turn it on in the app.
 * Columns are found by their header names. Missing tracking columns are added at the far right.
 */

var TOKEN = 'PASTE_YOUR_TOKEN_HERE';
// Shared calendars to read for partner calls, besides your own, e.g. ['someone@yourcompany.com'].
// Each must be shared with the account this script runs as; ones that aren't are skipped.
var EXTRA_CALENDARS = [];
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
  if (!p.cb) return ContentService.createTextOutput('Handshake is allowed for ' + Session.getEffectiveUser().getEmail() + '. You can close this tab and reload Handshake.');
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
    if (req.action === 'list' || req.action === 'thread') return { ok: true, data: handle_(req) };
    var lock = LockService.getDocumentLock();
    lock.waitLock(req.action === 'sync' ? 5000 : 30000);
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
    case 'draft': return draft_(Number(req.row));
    case 'send': return send_(Number(req.row), !!req.force);
    case 'followup': return followup_(Number(req.row), String(req.text || ''));
    case 'reply': return reply_(Number(req.row), String(req.text || ''), String(req.mode || 'preview'));
    case 'thread': return thread_(Number(req.row));
    case 'meet': return meet_(Number(req.row), req);
    case 'sync': return sync_();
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
    syncOn: !!P.getProperty('syncOn'),
    briefOn: !!P.getProperty('briefOn'),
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
  if (P.getProperty('syncOn')) ScriptApp.newTrigger('autoSync').timeBased().everyMinutes(15).create();
  if (P.getProperty('briefOn')) ScriptApp.newTrigger('morningBrief').timeBased().atHour(9).nearMinute(30).everyDays(1).inTimezone(tz_()).create();
}

function capCheck_() {
  var s = settings_(null);
  if (s.sentToday >= s.cap) throw new Error('Daily send cap reached (' + s.cap + ' today). This protects your domain. Change it in Settings if needed.');
}
function countSend_() {
  var k = 'sent:' + today_(), P = props_();
  P.setProperty(k, String((Number(P.getProperty(k)) || 0) + 1));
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

function emails_(s) {
  return String(s || '').split(/[,;\s]+/).filter(function (x) { return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x); });
}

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

/** Checks the row and returns what the email will be. */
function compose_(o) {
  skipCheck_(o);
  var to = emails_(o.to), cc = emails_(o.cc);
  var subject = String(o.subject || '').trim(), body = String(o.body || '');
  if (!to.length) throw new Error('No email address for ' + o.company + '. Use the form link.');
  if (!subject || !body.trim()) throw new Error('Subject or email body is empty.');
  var left = (subject + body).match(/\[[^\]]+\]/);
  if (left) throw new Error('The email still has ' + left[0] + '. Fill it in first.');
  var opts = { htmlBody: toHtml_(body, o.company) };
  if (cc.length) opts.cc = cc.join(', ');
  return { to: to, subject: subject, body: body, opts: opts };
}

function draft_(r) {
  var sh = sh_(), L = layout_(sh);
  var m = compose_(readRow_(sh, L, r));
  GmailApp.createDraft(m.to.join(', '), m.subject, m.body, m.opts);
  return update_(r, { draftedOn: today_() });
}

function sentThread_(o) {
  if (o.threadId) { try { var t = GmailApp.getThreadById(o.threadId); if (t) return t; } catch (err) {} }
  var to = emails_(o.to)[0], subject = String(o.subject || '').replace(/"/g, '').trim();
  if (!to || !subject) return null;
  var found = GmailApp.search('to:' + to + ' subject:"' + subject + '" -in:drafts', 0, 1);
  return found.length ? found[0] : null;
}

/**
 * Puts the Partnership Outreach label on every outreach thread you have sent, however it was sent
 * (from the hub, from a Gmail draft, or by hand), including follow-ups and replies in that thread.
 * Finds them by the fixed subject line, so rows in any status are covered.
 */
function labelAll_() {
  var l = GmailApp.getUserLabelByName(LABEL) || GmailApp.createLabel(LABEL);
  var q = 'in:sent subject:"' + SUBJECT_TAIL + '" -label:' + LABEL.toLowerCase().replace(/\s+/g, '-');
  var total = 0;
  for (var i = 0; i < 10; i++) {
    var found = GmailApp.search(q, 0, 100);
    if (!found.length) break;
    l.addToThreads(found);
    total += found.length;
    if (found.length < 100) break;
  }
  return total;
}

/** Run this from the editor to label all outreach threads right away. */
function labelOutreachThreads() { Logger.log('Labelled ' + labelAll_() + ' threads'); }

function label_(thread) {
  if (!thread) return;
  try {
    var l = GmailApp.getUserLabelByName(LABEL) || GmailApp.createLabel(LABEL);
    thread.addLabel(l);
  } catch (err) {}
}

/** The whole email trail with this partner: your emails, follow-ups, their replies and bounce notices. */
/**
 * The whole conversation with one partner, oldest first, like a Gmail thread: your outreach thread plus
 * any other real conversation with them (their reply in a new thread, an inbound email, a booking).
 * Newsletters and job alerts from the same company are left out. Also returns who a reply would go to.
 */
function thread_(r) {
  var sh = sh_(), L = layout_(sh);
  var o = readRow_(sh, L, r);
  var me = ourAddrs_();
  var myDomain = (Session.getEffectiveUser().getEmail().split('@')[1] || '').toLowerCase();
  var isMe = function (f) { f = lower_(f); return me.some(function (m) { return m && f.indexOf(m) >= 0; }); };
  var threads = [], ids = {};
  var add = function (t) { if (t && !ids[t.getId()]) { ids[t.getId()] = 1; threads.push(t); } };
  var sent = sentThread_(o);
  add(sent);
  var keys = partnerKeys_(o, myDomain);
  if (keys.length) {
    var q = '{' + keys.slice(0, 12).map(function (k) { return 'from:' + k + ' to:' + k; }).join(' ') + '} newer_than:180d -in:drafts -in:trash -in:spam';
    GmailApp.search(q, 0, 20).forEach(function (t) {
      if (ids[t.getId()]) return;
      var aboutUs = /interview kickstart|partner/i.test(t.getFirstMessageSubject());
      var msgs = t.getMessages();
      if (aboutUs || msgs.some(function (m) { return !m.isDraft() && isMe(m.getFrom()); })) add(t);
    });
  }
  if (!threads.length) return { messages: [], url: '', reply: null };
  var seen = {}, messages = [];
  threads.forEach(function (t) {
    t.getMessages().forEach(function (m) {
      if (m.isDraft() || seen[m.getId()]) return;
      seen[m.getId()] = 1;
      var f = m.getFrom();
      var bounce = /mailer-daemon|postmaster/i.test(f);
      var body = m.getPlainBody() || '';
      messages.push({
        id: m.getId(), thread: t.getId(), from: f, to: m.getTo(), cc: m.getCc(), date: m.getDate().toISOString(), subject: m.getSubject(),
        mine: isMe(f), bounce: bounce,
        text: (bounce ? body : stripQuote_(body, 5000)).slice(0, 5000)
      });
    });
  });
  messages.sort(function (x, y) { return x.date < y.date ? -1 : 1; });
  // A reply goes to the thread with the newest message from them (as the Reply button does).
  var reply = null;
  try { var rt = replyThread_(o); if (rt) reply = replyRecipients_(rt); } catch (err) {}
  var latest = threads.slice().sort(function (x, y) { return y.getLastMessageDate() - x.getLastMessageDate(); })[0];
  return { messages: messages, url: 'https://mail.google.com/mail/u/0/#all/' + (sent || latest).getId(), reply: reply, threads: threads.length };
}

/**
 * Sends one partner's first email from your Gmail, then marks the row Sent (Sent on today, follow-up in 5 days).
 * If you already saved a Gmail draft for it (same subject and recipient), that draft is sent.
 */
function send_(r, force) {
  var sh = sh_(), L = layout_(sh);
  var o = readRow_(sh, L, r);
  var S = S_(statuses_(sh, L));
  if (!force && o.status && o.status !== S.fresh) throw new Error(o.company + ' is already "' + o.status + '". Not sent again.');
  var m = compose_(o);
  capCheck_();
  var first = m.to[0].toLowerCase();
  var draft = null;
  GmailApp.getDrafts().some(function (d) {
    var msg = d.getMessage();
    if (msg.getSubject() === m.subject && msg.getTo().toLowerCase().indexOf(first) >= 0) { draft = d; return true; }
    return false;
  });
  var threadId = '';
  if (draft) threadId = draft.send().getThread().getId();
  else GmailApp.sendEmail(m.to.join(', '), m.subject, m.body, m.opts);
  countSend_();
  if (!threadId) { Utilities.sleep(1500); var t = sentThread_({ to: o.to, subject: m.subject }); if (t) threadId = t.getId(); }
  if (threadId) label_(GmailApp.getThreadById(threadId));
  var res = update_(r, { status: S.sent, sentOn: today_(), threadId: threadId, followUps: '0' });
  res._sentFrom = draft ? 'draft' : 'new';
  return res;
}

/** Sends follow-up number (followUps + 1) as a reply in the same Gmail thread as the first email. */
function followup_(r, text) {
  var sh = sh_(), L = layout_(sh);
  var o = readRow_(sh, L, r);
  var S = S_(statuses_(sh, L));
  skipCheck_(o);
  if (o.status !== S.sent) throw new Error('Follow-ups go only to partners in "' + S.sent + '" who have not replied.');
  if (o.bouncedOn) throw new Error('The first email bounced. Find a new contact first.');
  var n = (Number(o.followUps) || 0) + 1;
  if (n > MAX_FOLLOW_UPS) throw new Error('Already sent ' + MAX_FOLLOW_UPS + ' follow-ups.');
  text = String(text || '').trim();
  if (!text) throw new Error('The follow-up text is empty.');
  var left = text.match(/\[[^\]]+\]/);
  if (left) throw new Error('The follow-up still has ' + left[0] + '. Fill it in first.');
  var to = emails_(o.to), cc = emails_(o.cc);
  if (!to.length) throw new Error('No email address for ' + o.company + '.');
  capCheck_();
  var thread = sentThread_(o);
  var html = toHtml_(text, o.company);
  var sentInThread = false;
  if (thread) {
    var d = thread.createDraftReplyAll(text, { htmlBody: html });
    var m = d.getMessage();
    var rcpt = (m.getTo() + ',' + m.getCc()).toLowerCase();
    if (rcpt.indexOf(to[0].toLowerCase()) >= 0) { d.send(); sentInThread = true; }
    else d.deleteDraft();
  }
  if (!sentInThread) {
    var opts = { htmlBody: html };
    if (cc.length) opts.cc = cc.join(', ');
    GmailApp.sendEmail(to.join(', '), 'Re: ' + String(o.subject || '').trim(), text, opts);
  }
  countSend_();
  label_(thread || sentThread_(o));
  var t = today_();
  var res = update_(r, {
    followUps: String(n), lastFollowUp: t,
    followUp: n < MAX_FOLLOW_UPS ? plusDays_(t, SECOND_FOLLOW_UP_DAYS) : '',
    threadId: thread ? thread.getId() : o.threadId
  });
  res._inThread = sentInThread;
  return res;
}

/** Rows marked Skip (competitors, conflicts, duplicates) are kept for reference and can never be emailed. */
function skipCheck_(o) {
  if (/^skip/i.test(String(o.status || '')) || /^skip/i.test(String(o.notes || '')))
    throw new Error(o.company + ' is marked Skip (' + String(o.notes || 'see Notes').slice(0, 120) + '). It is never emailed.');
}

/* ---------------- Writing back to a partner ---------------- */

function myAddrs_() {
  return [Session.getEffectiveUser().getEmail()].concat(GmailApp.getAliases()).map(function (x) { return x.toLowerCase(); });
}

/** Every address on our side: yours, your aliases, and anyone at your company's domain (india.sales@, mohit.mundhara@,
 *  colleagues you loop in). A message from any of these is never counted as a partner's reply. */
function ourAddrs_() {
  var d = (Session.getEffectiveUser().getEmail().split('@')[1] || '').toLowerCase();
  return myAddrs_().concat(d ? ['@' + d] : []);
}

/** The Gmail thread to reply in: the outreach thread, or a newer thread from one of the partner's addresses. */
function replyThread_(o) {
  var t = sentThread_(o);
  var addrs = emails_([o.to, o.cc, o.contacts].join(',')).map(function (e) { return e.toLowerCase(); });
  if (addrs.length) {
    GmailApp.search('from:(' + addrs.join(' OR ') + ') newer_than:120d -in:drafts -in:trash -in:spam', 0, 5).forEach(function (x) {
      if (!t || x.getLastMessageDate() > t.getLastMessageDate()) t = x;
    });
  }
  return t;
}

/** Who a reply-all to the last message of the thread would go to (without you). */
function replyRecipients_(t) {
  var msgs = t.getMessages().filter(function (m) { return !m.isDraft(); });
  var last = msgs[msgs.length - 1], me = myAddrs_();
  var pick = function (s) {
    return (String(s || '').match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || []).map(function (x) { return x.toLowerCase(); })
      .filter(function (x, i, a) { return a.indexOf(x) === i && !me.some(function (m) { return m && x === m; }); });
  };
  var mine = me.some(function (m) { return m && String(last.getFrom()).toLowerCase().indexOf(m) >= 0; });
  var to = mine ? pick(last.getTo()) : pick(last.getFrom() + ',' + last.getTo());
  var cc = pick(last.getCc()).filter(function (x) { return to.indexOf(x) < 0; });
  return { to: to, cc: cc, subject: last.getSubject(), lastFrom: last.getFrom(), lastDate: last.getDate().toISOString(), url: 'https://mail.google.com/mail/u/0/#all/' + t.getId() };
}

/**
 * Writes back to a partner in their Gmail thread, as reply-all to the latest message.
 * mode 'preview' only says who it goes to; 'draft' saves it as a Gmail draft; 'send' sends it now.
 */
function reply_(r, text, mode) {
  var sh = sh_(), L = layout_(sh), o = readRow_(sh, L, r);
  skipCheck_(o);
  var t = replyThread_(o);
  if (!t) throw new Error('No Gmail thread with ' + o.company + ' in this mailbox. Reply from Gmail this time.');
  var who = replyRecipients_(t);
  if (mode === 'preview') return who;
  text = String(text || '').trim();
  if (!text) throw new Error('The reply is empty.');
  var left = text.match(/\[[^\]]+\]/);
  if (left) throw new Error('The reply still has ' + left[0] + '. Fill it in first.');
  var partner = emails_([o.to, o.cc, o.contacts].join(',')).map(function (e) { return e.toLowerCase(); });
  var doms = partner.map(function (e) { return e.split('@')[1]; });
  var all = who.to.concat(who.cc);
  var ok = all.some(function (a) { return partner.indexOf(a) >= 0 || doms.indexOf(a.split('@')[1]) >= 0; });
  if (!ok) throw new Error('The latest message in that thread is not from ' + o.company + ' (' + all.join(', ') + '). Reply from Gmail this time.');
  if (mode === 'send') capCheck_();
  var d = t.createDraftReplyAll(text, { htmlBody: toHtml_(text, o.company) });
  var fields = { replyDraft: text, replyDraftOn: String(Date.now()) }; // milliseconds, so the sheet keeps the time
  if (mode === 'send') {
    d.send();
    countSend_();
    fields = { replyDraft: '', replyDraftOn: '', lastReplySent: today_() };
  }
  label_(t);
  if (!o.threadId) fields.threadId = t.getId();
  var res = update_(r, fields);
  res._reply = { mode: mode, to: who.to, cc: who.cc, subject: who.subject, url: who.url };
  return res;
}

/* ---------------- Replies ---------------- */

function stripQuote_(t, max) {
  t = String(t || '').replace(/\r/g, '');
  var cut = t.search(/\n\s*On .{3,200}wrote:|\n>|\n-{2,}\s*Original Message|\nFrom: .+\nSent: /i);
  if (cut > 0) t = t.slice(0, cut);
  return t.replace(/\n{3,}/g, '\n\n').trim().slice(0, max || 600);
}

function classify_(subject, text) {
  var s = (subject + '\n' + text).replace(/[\u2018\u2019\u02bc]/g, "'"); // curly apostrophes, as in "Let’s"
  if (/out of (the )?office|auto(matic)?[- ]?reply|autoreply|on leave|on vacation|away until|limited access to (my )?email|currently (away|travelling|traveling)/i.test(s)) return 'Out of office';
  if (/not interested|no,? thanks|not a (good )?fit|not looking|unsubscribe|remove me|we('ll| will) pass|not at this time|decline/i.test(s)) return 'Not interested';
  if (/not the right person|wrong person|reach out to|better person|looping in|cc'?ing|forward(ed|ing)? (this|your)/i.test(s)) return 'Wrong person';
  if (/next (week|month|quarter|year)|after (the|our)|circle back|later this|busy (right now|at the moment)|reconnect/i.test(s) && !/(happy|glad) to|sounds (good|great)|let'?s/i.test(s)) return 'Not now';
  if (/interested|sounds (good|great)|happy to|glad to|let'?s (chat|talk|connect|schedule|set up)|schedule|calendly|available|book a|hop on|a call|meet/i.test(s)) return 'Interested';
  return 'Reply';
}

var FREE_MAIL = /^(gmail|googlemail|yahoo|ymail|outlook|hotmail|live|msn|icloud|me|proton|protonmail|rediffmail|aol|zoho)\./i;
function lower_(x) { return String(x || '').toLowerCase(); }
function addrsIn_(s) { return (String(s || '').match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || []).map(lower_); }

/**
 * What identifies a partner in Gmail and Calendar: their company domain, or the exact address
 * when it is a free mailbox (gmail.com and the like). Our own colleagues are never counted.
 */
function partnerKeys_(o, myDomain) {
  var keys = [];
  emails_([o.to, o.cc, o.contacts].join(',')).map(lower_).forEach(function (a) {
    var d = a.split('@')[1];
    if (!d || d === myDomain) return;
    var k = FREE_MAIL.test(d) ? a : d;
    if (keys.indexOf(k) < 0) keys.push(k);
  });
  return keys;
}
function hits_(addr, keys) { return keys.indexOf(addr) >= 0 || keys.indexOf(addr.split('@')[1]) >= 0; }

/** Recent Gmail threads with any partner (last 30 days), searched by partner domain only. */
var BULK_FROM = /(no-?reply|donotreply|notifications?|alerts?|jobs?|newsletter|digest|mailer|marketing|updates?|news)@/i;
function partnerThreads_(allKeys, me) {
  var seen = {}, out = [];
  var isMe = function (f) { f = lower_(f); return me.some(function (m) { return m && f.indexOf(m) >= 0; }); };
  for (var i = 0; i < allKeys.length; i += 10) {
    var part = allKeys.slice(i, i + 10).map(function (k) { return 'from:' + k + ' to:' + k; }).join(' ');
    GmailApp.search('{' + part + '} newer_than:30d -in:drafts -in:trash -in:spam -category:promotions -category:social', 0, 50).forEach(function (t) {
      if (seen[t.getId()]) return;
      seen[t.getId()] = 1;
      var aboutUs = /interview kickstart|partner/i.test(t.getFirstMessageSubject());
      var raw = t.getMessages().filter(function (m) { return !m.isDraft(); });
      // Only real conversations: you wrote in the thread, or it is about Interview Kickstart or a partnership.
      // Everything else (newsletters, job alerts from the same company) is dropped before any slow reads.
      if (!aboutUs && !raw.some(function (m) { return isMe(m.getFrom()); })) return;
      var msgs = raw.map(function (m) {
        var from = m.getFrom(), bulk = BULK_FROM.test(from);
        if (!bulk && !isMe(from)) { try { bulk = !!m.getHeader('List-Unsubscribe'); } catch (err) {} }
        return { m: m, from: addrsIn_(from), all: addrsIn_([from, m.getTo(), m.getCc()].join(',')), date: m.getDate(), bulk: bulk };
      });
      out.push({ t: t, msgs: msgs, aboutUs: true });
    });
  }
  return out;
}

/**
 * Calendar events from 30 days ago to 90 days ahead, from every calendar this account can see:
 * its own calendars plus the shared outreach calendars listed in EXTRA_CALENDARS.
 * Guests include the organiser, and any address written in the description (booking pages put the
 * booker's email there). Events you declined are left out.
 */
function calendarCalls_() {
  var now = new Date();
  var from = new Date(now.getTime() - 30 * 864e5), to = new Date(now.getTime() + 90 * 864e5);
  // Your own calendars, plus the shared outreach calendars named in EXTRA_CALENDARS (only if shared with you).
  // Colleagues' calendars you merely subscribe to are not read.
  var cals = [];
  try { cals = CalendarApp.getAllOwnedCalendars(); } catch (err) {}
  if (!cals.length) cals = [CalendarApp.getDefaultCalendar()];
  EXTRA_CALENDARS.forEach(function (id) { try { var c = CalendarApp.getCalendarById(id); if (c) cals.push(c); } catch (err) {} });
  var seen = {}, out = [];
  cals.forEach(function (cal) {
    var id = '';
    try { id = String(cal.getId()); } catch (err) {}
    if (/#holiday|#contacts|#weeknum|group\.v\.calendar\.google/i.test(id)) return;
    var evs = [];
    try { evs = cal.getEvents(from, to); } catch (err) { return; }
    evs.forEach(function (e) {
      var start = e.getStartTime(), k = e.getId() + '|' + start.getTime();
      if (seen[k]) return;
      seen[k] = 1;
      try { if (String(e.getMyStatus()) === 'NO') return; } catch (err) {}
      var guests = [], desc = '';
      try { guests = e.getGuestList(true).map(function (g) { return lower_(g.getEmail()); }); } catch (err) {}
      try { guests = guests.concat(e.getCreators().map(lower_)); } catch (err) {}
      try { desc = String(e.getDescription() || ''); } catch (err) {}
      guests = guests.concat(addrsIn_(desc));
      out.push({ start: start, title: e.getTitle(), desc: lower_(desc), guests: guests });
    });
  });
  return out;
}

/** Ways the company may be written in an event title: "DevFest Pune 2026 (GDG Pune)" gives "devfest pune" and
 *  "gdg pune"; "AnitaB.org India" also gives "anitab". Short names (AIM, EFY) must match as whole words. */
function callNames_(company) {
  var c = lower_(company), names = [];
  var add = function (x) {
    x = String(x).replace(/\b20\d\d\b/g, '').replace(/\s+/g, ' ').trim();
    if (x.length >= 3 && names.indexOf(x) < 0) names.push(x);
  };
  [c.replace(/\(.*?\)/g, '')].concat((c.match(/\(([^)]*)\)/g) || []).map(function (x) { return x.slice(1, -1); })).forEach(function (x) {
    add(x);
    (x.match(/\b([a-z0-9-]{5,})\.(org|com|in|io|ai|tech|club|co|dev)\b/g) || []).forEach(function (d) { add(d.split('.')[0]); });
  });
  return names;
}
function nameIn_(text, x) {
  if (x.length >= 5) return text.indexOf(x) >= 0;
  return new RegExp('(^|[^a-z0-9])' + x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^a-z0-9]|$)').test(text);
}

/** The call with this partner: the next one if any, else the latest in the past 30 days.
 *  Matches a partner address among the guests, or the company name in the title (or, for longer names, the description). */
function callFor_(events, keys, company) {
  var names = callNames_(company);
  var now = new Date(), next = null, last = null;
  events.forEach(function (e) {
    var guest = keys.length && e.guests.some(function (g) { return hits_(g, keys); });
    var t = lower_(e.title);
    var titled = names.some(function (x) { return nameIn_(t, x) || (x.length >= 8 && e.desc.indexOf(x) >= 0); });
    if (!guest && !titled) return;
    if (e.start >= now) { if (!next || e.start < next.start) next = e; }
    else if (!last || e.start > last.start) last = e;
  });
  return next || last;
}

/**
 * Sync: reads Gmail and Calendar and updates every open row (Not sent, Sent, Replied, Call booked).
 *  - first email sent, bounces and out-of-office (as before);
 *  - partner replies, including ones in a new thread or to an inbound email;
 *  - your own replies sent straight from Gmail ("Last reply sent");
 *  - calls on your Calendar with the partner, however they were booked (their booking link, an invite
 *    you sent from Calendar, or the hub): the row moves to Call booked with the date.
 * Rows marked Skip or Declined are left alone.
 */
function sync_() {
  var sh = sh_(), L = layout_(sh), n = sh.getLastRow();
  var S = S_(statuses_(sh, L));
  var me = ourAddrs_();
  var myDomain = (Session.getEffectiveUser().getEmail().split('@')[1] || '').toLowerCase();
  var isMe = function (f) { f = lower_(f); return me.some(function (m) { return m && f.indexOf(m) >= 0; }); };
  var res = { sent: 0, replied: 0, bounced: 0, ooo: 0, calls: 0, myReplies: 0, labelled: labelAll_() };
  var open = [S.fresh, S.sent, S.replied, S.call, ''];
  var rows = [], allKeys = [];
  for (var r = 2; r <= n; r++) {
    var o = readRow_(sh, L, r);
    if (!o.company || open.indexOf(o.status) < 0 || /^skip/i.test(String(o.notes || ''))) continue;
    o._keys = partnerKeys_(o, myDomain);
    o._keys.forEach(function (k) { if (allKeys.indexOf(k) < 0) allKeys.push(k); });
    rows.push(o);
  }
  var started = Date.now(), BUDGET = 270000; // stop before Apps Script's 6-minute limit; the rest waits for the next sync
  var threads = allKeys.length ? partnerThreads_(allKeys, me) : [];
  var events = [];
  try { events = calendarCalls_(); } catch (err) {}

  // Calls first (fast, no Gmail reads), so a booking always shows even if the Gmail pass runs out of time.
  res.callList = [];
  rows.forEach(function (o) {
    try { callRow_(o); } catch (err) { res.errors = (res.errors || 0) + 1; }
  });
  // Gmail pass. Replied and Call booked rows go first; the rest start where the last sync stopped.
  var P = props_(), cursor = Number(P.getProperty('SYNC_CURSOR') || 0);
  var hot = rows.filter(function (o) { return o.status === S.replied || o.status === S.call; });
  var rest = rows.filter(function (o) { return hot.indexOf(o) < 0; });
  if (cursor >= rest.length) cursor = 0;
  rest = rest.slice(cursor).concat(rest.slice(0, cursor));
  var done = 0;
  hot.concat(rest).forEach(function (o, i) {
    if (Date.now() - started > BUDGET) { res.partial = true; return; }
    try { syncRow_(o); } catch (err) { res.errors = (res.errors || 0) + 1; }
    if (i >= hot.length) done++;
  });
  P.setProperty('SYNC_CURSOR', String(res.partial ? (cursor + done) % Math.max(rest.length, 1) : 0));
  return res;

  /** Calendar match for one row. Partner addresses = the row's To/CC/contacts plus anyone from their side
   *  who wrote in a thread with them (a colleague they forwarded to, or a personal address). */
  function callRow_(o) {
    var keys = o._keys.slice();
    if (keys.length) threads.forEach(function (x) {
      if (!x.msgs.some(function (q) { return q.all.some(function (a) { return hits_(a, o._keys); }); })) return;
      x.msgs.forEach(function (q) {
        if (q.bulk) return;
        q.from.forEach(function (a) {
          var d = a.split('@')[1];
          if (!d || d === myDomain || isMe(a) || keys.indexOf(a) >= 0) return;
          keys.push(a);
        });
      });
    });
    var mailed = o.status === S.sent || o.status === S.replied || o.status === S.call;
    // Rows not emailed yet only match on the company name in the title, never on a guest's domain.
    var ev = callFor_(events, mailed ? keys : [], o.company);
    if (!ev) return;
    res.callList.push(o.company + ' (' + Utilities.formatDate(ev.start, tz_(), 'd MMM') + ')');
    if (o.status === S.call && o.meetingOn === fmt_(ev.start)) return;
    var f = { status: S.call, meetingOn: fmt_(ev.start), next: 'Call ' + Utilities.formatDate(ev.start, tz_(), 'd MMM, h:mm a') };
    if (!o.deal) f.deal = 'Exploring';
    update_(o._row, f);
    o.status = S.call; o.meetingOn = f.meetingOn; o.deal = o.deal || 'Exploring';
    res.calls++;
  }

  function syncRow_(o) {
    var f = {}, keys = o._keys;
    var sent = sentThread_(o);
    var firstMine = null, bounce = null, replies = [], mineAll = [];
    if (sent) {
      sent.getMessages().forEach(function (m) {
        if (m.isDraft()) return;
        var from = m.getFrom();
        if (/mailer-daemon|postmaster/i.test(from)) { bounce = bounce || m.getDate(); return; }
        if (isMe(from)) { mineAll.push(m.getDate()); if (!firstMine || m.getDate() < firstMine) firstMine = m.getDate(); }
        else replies.push(m);
      });
      if (!firstMine) sent = null;
    }
    if (o.status === S.fresh || o.status === '') {
      if (!sent) return; // not sent yet: nothing else to look at
    }
    if (sent) {
      label_(sent);
      if (!o.threadId) f.threadId = sent.getId();
      if (!o.sentOn) f.sentOn = fmt_(firstMine);
      if (bounce && !o.bouncedOn) { f.bouncedOn = fmt_(bounce); f.replyType = 'Bounced'; f.followUp = ''; res.bounced++; }
      replies = replies.filter(function (m) { return m.getDate() > firstMine; });
    }
    // Other recent threads with this partner (new threads, inbound emails, booking confirmations).
    if (keys.length) {
      threads.forEach(function (x) {
        if (sent && x.t.getId() === sent.getId()) return;
        if (!x.msgs.some(function (q) { return q.all.some(function (a) { return hits_(a, keys); }); })) return;
        // Only real conversations: you wrote in the thread, or it is about Interview Kickstart or a partnership.
        // Newsletters and job alerts from the same company are ignored.
        if (!x.aboutUs && !x.msgs.some(function (q) { return isMe(q.m.getFrom()); })) return;
        x.msgs.forEach(function (q) {
          if (q.bulk) return;
          if (isMe(q.m.getFrom())) mineAll.push(q.date);
          else if (q.from.some(function (a) { return hits_(a, keys); }) && (!firstMine || q.date > firstMine)) replies.push(q.m);
        });
        if (o.status === S.replied || o.status === S.call) label_(x.t);
      });
    }
    replies.sort(function (a, b) { return a.getDate() - b.getDate(); });
    var real = null, ooo = null, lastTheirs = null;
    replies.forEach(function (m) {
      var type = classify_(m.getSubject(), stripQuote_(m.getPlainBody()));
      if (type === 'Out of office') { ooo = ooo || m; return; }
      real = real || { m: m, type: type };
      lastTheirs = m.getDate();
    });
    var status = o.status;
    // Rows an older sync marked Replied because of a message from our own side (india.sales@, mohit.mundhara@ or a
    // colleague looped in): keep the partner's real reply if there is one, otherwise put the row back to Sent.
    var ours = o.status === S.replied && myDomain && !o.deal &&
      String(o.reply || '').split('\n')[0].toLowerCase().indexOf('@' + myDomain) >= 0;
    if (ours) {
      if (real) { f.repliedOn = fmt_(real.m.getDate()); f.replyType = real.type; f.reply = stripQuote_(real.m.getPlainBody()); }
      else { f.status = status = S.sent; f.repliedOn = ''; f.replyType = ''; f.reply = ''; res.unmarked = (res.unmarked || 0) + 1; }
    } else if (real && (o.status === S.fresh || o.status === S.sent || o.status === '')) {
      f.status = status = S.replied; f.repliedOn = fmt_(real.m.getDate()); f.replyType = real.type;
      if (!o.reply) f.reply = stripQuote_(real.m.getPlainBody());
      res.replied++;
    } else if (!real && sent) {
      if (ooo && o.replyType !== 'Out of office' && !f.bouncedOn) { f.replyType = 'Out of office'; res.ooo++; }
      if (o.status !== S.sent && (o.status === S.fresh || o.status === '')) { f.status = status = S.sent; res.sent++; }
    }
    // Your own reply sent from Gmail, after their latest message.
    if (lastTheirs) {
      var myLast = null;
      mineAll.forEach(function (d) { if (d > lastTheirs && (!myLast || d > myLast)) myLast = d; });
      if (myLast && fmt_(myLast) > String(o.lastReplySent || '')) { f.lastReplySent = fmt_(myLast); res.myReplies++; }
    }
    // Calls are matched in callRow_ before this pass.
    if (Object.keys(f).length) update_(o._row, f);
  }
}

/* ---------------- Calendar ---------------- */

/** Books the call: creates a Calendar event (optionally inviting the partner) and marks the row Call booked. */
function meet_(r, req) {
  var sh = sh_(), L = layout_(sh);
  var o = readRow_(sh, L, r);
  var S = S_(statuses_(sh, L));
  var start = new Date(req.start);
  if (isNaN(start)) throw new Error('Pick a date and time for the call.');
  var end = new Date(start.getTime() + (Number(req.minutes) || 30) * 60000);
  var guests = req.invite ? emails_(o.to).concat(emails_(req.guests || '')).join(',') : '';
  var ev = CalendarApp.getDefaultCalendar().createEvent(
    String(req.title || ('Interview Kickstart x ' + o.company)), start, end,
    { description: String(req.brief || ''), guests: guests, sendInvites: !!req.invite }
  );
  var res = update_(r, { status: S.call, meetingOn: fmt_(start), next: 'Call ' + Utilities.formatDate(start, tz_(), 'd MMM, h:mm a'), deal: o.deal || 'Exploring' });
  res._event = ev.getId();
  return res;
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

function autoSync() {
  var lock = LockService.getDocumentLock();
  if (!lock.tryLock(10000)) return;
  try { sync_(); props_().setProperty('lastAutoSync', new Date().toISOString()); } finally { lock.releaseLock(); }
}

/** Emails you (only you) a short brief for the day. */
function morningBrief() {
  var data = list_(), t = data.today, y = plusDays_(t, -1), s = data.settings;
  var S = S_(data.statuses);
  var rows = data.rows;
  var due = rows.filter(function (r) { return r.status === S.sent && r.followUp && r.followUp <= t && !r.bouncedOn; });
  var newReplies = rows.filter(function (r) { return r.repliedOn && r.repliedOn >= y; });
  var calls = rows.filter(function (r) { return r.status === S.call && r.meetingOn === t; });
  var bounced = rows.filter(function (r) { return r.bouncedOn && r.bouncedOn >= y; });
  var ready = rows.filter(function (r) { return (r.status === S.fresh || !r.status) && emails_(r.to).length && !/\[[^\]]+\]/.test((r.subject || '') + (r.body || '')); });
  var sentY = rows.filter(function (r) { return r.sentOn === y; }).length;
  var li = function (list, fn) { return list.length ? '<ul>' + list.slice(0, 15).map(function (r) { return '<li><b>' + esc_(r.company) + '</b>' + (fn ? ' · ' + esc_(fn(r)) : '') + '</li>'; }).join('') + '</ul>' : '<p style="color:#64748b">None</p>'; };
  var html = '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#0f172a;max-width:560px">' +
    '<h2 style="margin:0 0 4px">Good morning. Here is today.</h2>' +
    '<p style="color:#64748b;margin:0 0 16px">' + sentY + ' sent yesterday · goal today ' + s.goal + ' · ' + ready.length + ' ready to send</p>' +
    '<h3>Calls today (' + calls.length + ')</h3>' + li(calls, function (r) { return r.next || ''; }) +
    '<h3>New replies (' + newReplies.length + ')</h3>' + li(newReplies, function (r) { return r.replyType || 'Reply'; }) +
    '<h3>Follow-ups due (' + due.length + ')</h3>' + li(due, function (r) { return 'sent ' + r.sentOn; }) +
    (bounced.length ? '<h3>Bounced (' + bounced.length + ')</h3>' + li(bounced, function (r) { return r.to; }) : '') +
    (s.hubUrl ? '<p style="margin-top:20px"><a href="' + s.hubUrl + '" style="background:#2c5491;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">Open Handshake</a></p>' : '') +
    '</div>';
  var subject = 'Handshake: ' + due.length + ' follow-ups, ' + newReplies.length + ' new replies, ' + calls.length + ' calls today';
  GmailApp.sendEmail(s.me, subject, 'Open Handshake for details.', { htmlBody: html, name: 'Handshake by IK Team' });
}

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

function authorize() {
  GmailApp.getAliases();
  GmailApp.getUserLabelByName(LABEL) || GmailApp.createLabel(LABEL);
  CalendarApp.getDefaultCalendar().getName();
  ScriptApp.getProjectTriggers();
  var L = layout_(sh_());
  Logger.log('Authorized as ' + Session.getEffectiveUser().getEmail());
  Logger.log('Columns found: ' + JSON.stringify(Object.keys(L.map).reduce(function (o, k) { o[k] = L.head[L.map[k]]; return o; }, {})));
}

/** Run once from the editor to delete every scheduled trigger that YOU own in this project. */
function removeOldTriggers() {
  var n = 0;
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); n++; });
  Logger.log('Deleted ' + n + ' triggers');
}
