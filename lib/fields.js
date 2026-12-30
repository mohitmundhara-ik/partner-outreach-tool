// Canonical field keys. The Apps Script finds each column by its header name.
export const F = Object.fromEntries([
  'company', 'segment', 'companyType', 'status', 'sentOn', 'to', 'how', 'cc', 'audience', 'subject', 'body', 'form', 'route',
  'source', 'suggested', 'initiative', 'initiativeSource', 'verification', 'overlap', 'notes', 'reply', 'next',
  'draftedOn', 'followUp', 'repliedOn', 'meetingOn', 'updated',
  'followUps', 'lastFollowUp', 'bouncedOn', 'replyType', 'threadId', 'deal', 'link', 'leads', 'enrolments', 'contacts',
  'replyDraft', 'lastReplySent', 'website', 'replyDraftOn',
].map((k) => [k, k]));

export const DEFAULT_STATUSES = ['Not sent', 'Sent', 'Replied', 'Call booked', 'Declined', 'Skip'];

/** Maps whatever words the sheet's Status dropdown uses to a stage. */
export function stage(status) {
  const s = String(status || '').trim();
  if (!s || /not\s*sent|^new|to do|pending/i.test(s)) return 'new';
  if (/repl/i.test(s)) return 'replied';
  if (/call|meeting/i.test(s)) return 'call';
  if (/^sent|contacted|emailed|follow/i.test(s)) return 'sent';
  return 'closed';
}
export const FOLLOW_UP_DAYS = 5;
export const SECOND_FOLLOW_UP_DAYS = 7;
export const MAX_FOLLOW_UPS = 2;
export const DEAL_STAGES = ['Exploring', 'Proposal sent', 'Pilot', 'Live partner', 'Paused', 'Not a fit'];

/** Suggested follow-up text, shown only until you save your own in Settings. */
export const SUGGESTED_FOLLOW_UPS = [
  'Hi,\n\nJust bringing this back to the top of your inbox in case it got buried. I would love to explore how [Company] and Interview Kickstart could work together for your audience.\n\nWould a 30-minute conversation next week work for you?\n\nBest,\nKajol\nInterview Kickstart\n+91 90247 77644',
  'Hi,\n\nOne last note from my side. If a partnership is not a priority right now, no worries at all, and I am happy to reconnect later in the year.\n\nBest,\nKajol\nInterview Kickstart\n+91 90247 77644',
];
/**
 * A reply to suggest, only when it can be a good one without guessing: no [brackets] to fill.
 * Returns '' when there is nothing confident to suggest (paid pitches, questions that need your answer,
 * out of office, or you already replied after their last message).
 * `them` is the first name of the person who wrote last, when known.
 */
/**
 * A saved reply draft is out of date once a newer email lands in the thread.
 * Drafts saved before we stamped the time count as out of date once a reply has gone out.
 */
export function draftIsStale(row, msgs = []) {
  if (!row?.replyDraft) return false;
  const latest = [...(msgs || [])].reverse().find((m) => m && !m.bounce && m.date);
  const at = Number(row.replyDraftOn) || Date.parse(row.replyDraftOn || '') || 0;
  if (at) return !!latest && Date.parse(latest.date) > at;
  return !!row.lastReplySent || !!latest;
}

const DAY_FMT = { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long' };

export function suggestedReply(row, them = '', latest = null) {
  // With the conversation loaded, answer their newest email; if we wrote last, there is nothing to answer.
  if (latest && latest.mine) return '';
  const fresh = latest && !latest.mine && !latest.bounce;
  const type = fresh ? '' : String(row?.replyType || '').toLowerCase();
  const said = fresh ? String(latest.text || '') : String(row?.reply || '');
  const low = said.toLowerCase();
  if (!said && !type) return '';
  if (/out of office|bounce/.test(type)) return '';
  if (!fresh && row?.lastReplySent && row?.repliedOn && String(row.lastReplySent) >= String(row.repliedOn) && !/call/i.test(String(row?.status || ''))) return '';
  const name = them || (String(row?.body || '').match(/^Hi ([^,\n]+),/) || [])[1] || '';
  const greet = name ? `Hi ${name.split(' ')[0]},` : 'Hi,';
  const sign = '\n\nBest,\nKajol\nInterview Kickstart\n+91 90247 77644';
  // They need to move the call.
  if (/reschedul|postpone|another (time|day|slot)|can'?t make|cannot make|won'?t be able|not be able to (join|make)|stuck|exigenc|emergency|push (it|this|the call)|move (it|this|the call|our call)/i.test(said)) {
    const care = /stuck|exigenc|emergency|unwell|personal|sick/i.test(said) ? ' I hope everything is okay.' : '';
    const day = (said.match(/\b(mon|tues|wednes|thurs|fri|satur|sun)day\b/i) || [])[0];
    const at = (String(row?.next || '').match(/\d{1,2}(?::\d{2})?\s*[AP]M/i) || [])[0];
    let when = '';
    if (/tomorrow/i.test(said)) {
      const base = fresh && latest.date ? new Date(latest.date) : new Date();
      when = new Intl.DateTimeFormat('en-IN', DAY_FMT).format(new Date(base.getTime() + 864e5));
    } else if (day) when = day.charAt(0).toUpperCase() + day.slice(1).toLowerCase();
    if (when && /same time/i.test(said)) when += at ? ` at ${at.toUpperCase()} IST` : ' at the same time';
    return when
      ? `${greet}\n\nNo problem at all.${care} ${when} works for me. I'll update the calendar invite.${sign}`
      : `${greet}\n\nNo problem at all.${care} Could you share a time that works for you? I'll update the calendar invite.${sign}`;
  }
  const call = /call/i.test(String(row?.status || '')) && row?.meetingOn;
  if (call) {
    if (!fresh && row?.lastReplySent && String(row.lastReplySent) >= String(row.meetingOn || '')) return '';
    const when = (String(row?.next || '').match(/^Call (.+)$/) || [])[1] || '';
    return `${greet}\n\nThank you, looking forward to our conversation${when ? ' on ' + when + ' IST' : ''}. I'll share a short agenda before the call. If anything changes on your side, just let me know.${sign}`;
  }
  if (/sponsor|paid|pricing|package|deck|tier|budget|\bfee\b|revenue share/.test(low)) return '';
  if (/wrong|redirect|refer/.test(type))
    return `${greet}\n\nThank you for pointing me in the right direction. Would you be able to introduce me to the right person, or share the best email to reach them? I'd be grateful.${sign}`;
  if (/not now|later/.test(type))
    return `${greet}\n\nThank you for getting back to me, and that makes complete sense. I'll reach out again in a few months to see if the timing works better then.${sign}`;
  if (/not interested|declin/.test(type))
    return `${greet}\n\nThank you for taking the time to reply, I really appreciate it. If anything changes on your side, I'd be glad to reconnect.${sign}`;
  if (/website|link|more details|more info/.test(low) && !/call|connect|meet/.test(low))
    return `${greet}\n\nThank you for getting back to me. Here is our website: Interview Kickstart. Happy to walk you through how a partnership could work on a short call whenever it suits you.${sign}`;
  if (/interest|call|meeting/.test(type) || /connect|discuss|call|meet/.test(low)) {
    const m = said.match(/\b(next week|tomorrow|this week)?\s*(on\s+)?((?:mon|tues|wednes|thurs|fri|satur|sun)day(?:\s+or\s+(?:mon|tues|wednes|thurs|fri|satur|sun)day)?(?:\s+(?:morning|afternoon|evening))?)\b([^."\n]*?(?:between|from|at|after|before)\s+[^."\n]+)?/i);
    if (m) {
      const win = [m[3], m[1], (m[4] || '').trim()].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
      return `${greet}\n\nThank you, great to hear from you. ${win.charAt(0).toUpperCase() + win.slice(1)} works well for me. I'll send a calendar invite for a 30-minute call in that window. If a particular time suits you best, just let me know.${sign}`;
    }
    return `${greet}\n\nThank you, great to hear from you. Could you share two or three times that work for you next week? I'll send a calendar invite for a 30-minute call.${sign}`;
  }
  return '';
}

export const BOLD_WORDS = ['Interview Kickstart', '30-minute'];
export const IK_URL = 'https://interviewkickstart.com/in';
/** Bold words that are also links in the email. */
export const LINKS = { 'Interview Kickstart': IK_URL };
export const UTM = 'utm_source=partner_outreach&utm_medium=email&utm_campaign=ik_partnerships';
export const slugOf = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
/** The IK link with tracking (same as the Apps Script): utm_content = the partner. */
export const ikUrl = (company) => IK_URL + '?' + UTM + (slugOf(company) ? '&utm_content=' + slugOf(company) : '');

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Same HTML the Gmail draft gets: bold words, line breaks kept. */
export function emailHtml(text, company) {
  let html = esc(text || '');
  for (const w of BOLD_WORDS) {
    const b = '<b>' + esc(w) + '</b>';
    const href = LINKS[w] === IK_URL ? ikUrl(company) : LINKS[w];
    html = html.split(esc(w)).join(href ? '<a href="' + esc(href) + '" target="_blank" rel="noreferrer" title="' + esc(href) + '">' + b + '</a>' : b);
  }
  // Bullet lines like "• Easy to start: ..." get a bold lead-in.
  html = html.replace(/(^|\n)• ([^:\n<]{1,60}:)/g, '$1• <b>$2</b>');
  return html.replace(/\r?\n/g, '<br>');
}

export function emails(s) {
  return String(s || '')
    .split(/[,;\s]+/)
    .filter((x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x));
}

export function placeholders(text) {
  return String(text || '').match(/\[[^\]]+\]/g) || [];
}

/** Fill the master template for a new partner. */
export function fillTemplate(tpl, { company, initiative, name }) {
  const map = {
    '[Company]': company || '[Company]',
    '[specific initiative or offering]': initiative || '[specific initiative or offering]',
    '[Name]': name || '[Name]',
  };
  // No verified name: greet with a plain "Hi," (same as the sheet).
  const pre = (s) => (name ? s || '' : String(s || '').replace(/Hi \[Name\],/g, 'Hi,'));
  const fill = (s) => Object.entries(map).reduce((acc, [k, v]) => acc.split(k).join(v), pre(s));
  return { subject: fill(tpl?.subject), body: fill(tpl?.body) };
}

export function ymd(d = new Date(), tz = 'Asia/Kolkata') {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

export function addDays(ymdStr, n) {
  const [y, m, d] = ymdStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n, 12));
  return dt.toISOString().slice(0, 10);
}

export function prettyDate(s) {
  if (!s) return '';
  const [y, m, d] = s.split('-').map(Number);
  if (!y) return s;
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}
