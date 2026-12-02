'use client';
import { useState } from 'react';
import { emailHtml, fillTemplate, SUGGESTED_FOLLOW_UPS } from '@/lib/fields';

// Shows a template with the placeholders left in, so you can see where the partner details go.
function Preview({ subject, body }) {
  const m = fillTemplate({ subject, body }, { company: '', initiative: '', name: '' });
  return (
    <div className="mailbox">
      {subject ? <div className="mail-head"><b>{m.subject}</b></div> : null}
      <div className="mail small-mail" dangerouslySetInnerHTML={{ __html: emailHtml(m.body || '') }} />
    </div>
  );
}

/** A template card: preview by default, with an Edit button when it can be changed from here. */
function TplCard({ title, tag, tagClass, note, subject, value, cell, busy, onSave, empty }) {
  const [edit, setEdit] = useState(false);
  const [text, setText] = useState(value || '');
  return (
    <section className="card">
      <div className="card-head"><h2>{title}</h2><span className={'tag ' + tagClass}>{tag}</span></div>
      <p className="muted small">{note}</p>
      {!value && !text && !edit ? (
        <>
          <p className="muted small">{value == null ? `Saved in the sheet's Master email tab (cell ${cell}). It shows here once the latest script update is deployed.` : 'No draft right now.'}</p>
          {value != null && onSave && <div className="row-gap"><button className="btn ghost" disabled={busy} onClick={() => setEdit(true)}>Write a draft</button></div>}
        </>
      ) : edit ? (
        <>
          <textarea rows={16} value={text} onChange={(e) => setText(e.target.value)} />
          <div className="row-gap">
            <button className="btn primary" disabled={busy || !text.trim()} onClick={() => { onSave(text); setEdit(false); }}>Save</button>
            <button className="btn ghost" disabled={busy} onClick={() => { setText(value || ''); setEdit(false); }}>Cancel</button>
          </div>
        </>
      ) : (
        <>
          <Preview subject={subject} body={text} />
          {onSave && <div className="row-gap"><button className="btn ghost" disabled={busy} onClick={() => setEdit(true)}>Edit</button></div>}
        </>
      )}
    </section>
  );
}

export default function Templates({ data, busy, onSaveTemplate }) {
  const t = data.template || {};
  const draftNote = 'New version for review. Nothing is sent with it until you confirm the switch.';
  return (
    <div className="view">
      <div className="view-head"><div><h1>Email templates</h1><p className="muted">All your outreach wording in one place. The email in use sits on the left and the new draft on the right. [Company], [Name] and [specific initiative or offering] are filled in for each partner. Everything is stored in the sheet's Master email tab.</p></div></div>

      <h3>First email</h3>
      <div className="tpl-grid tpl-two">
        <TplCard key={"a" + (t.body || "")} title="In use" tag="sent to new partners" tagClass="t-green" subject={t.subject} value={t.body}
          note="Every new partner gets this one. It is edited in the sheet's Master email tab (cell A3)." />
        <TplCard title="New draft" tag="draft, not in use" tagClass="t-amber" subject={t.subject} value={t.firstDraft} key={"b" + (t.firstDraft || "")} cell="A12"
          note={draftNote} busy={busy} onSave={(x) => onSaveTemplate('draft', x)} />
      </div>

      <h3>Follow-up 1 <span className="muted small">· sent as a reply about 5 days after the first email</span></h3>
      <div className="tpl-grid tpl-two">
        <TplCard title="In use" tag={t.followUp1 ? 'saved' : 'suggested text'} tagClass={t.followUp1 ? 't-green' : 't-amber'} value={t.followUp1 || SUGGESTED_FOLLOW_UPS[0]} key={'c' + (t.followUp1 || '')}
          note="Used when you send follow-up 1." busy={busy} onSave={(x) => onSaveTemplate('f1', x)} />
        <TplCard title="New draft" tag="draft, not in use" tagClass="t-amber" value={t.followUp1Draft} key={"d" + (t.followUp1Draft || "")} cell="A15"
          note={draftNote} busy={busy} onSave={(x) => onSaveTemplate('d1', x)} />
      </div>

      <h3>Follow-up 2 <span className="muted small">· the last one, about 7 days after follow-up 1</span></h3>
      <div className="tpl-grid tpl-two">
        <TplCard title="In use" tag={t.followUp2 ? 'saved' : 'suggested text'} tagClass={t.followUp2 ? 't-green' : 't-amber'} value={t.followUp2 || SUGGESTED_FOLLOW_UPS[1]} key={'e' + (t.followUp2 || '')}
          note="Used when you send follow-up 2." busy={busy} onSave={(x) => onSaveTemplate('f2', x)} />
        <TplCard title="New draft" tag="draft, not in use" tagClass="t-amber" value={t.followUp2Draft} key={"f" + (t.followUp2Draft || "")} cell="A18"
          note={draftNote} busy={busy} onSave={(x) => onSaveTemplate('d2', x)} />
      </div>
    </div>
  );
}
