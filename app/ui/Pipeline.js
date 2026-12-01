'use client';
import { useState } from 'react';
import { F, stage, prettyDate } from '@/lib/fields';
import { SEGMENTS, segmentOf } from '@/lib/segments';
import { SegTag, Tag, action, followUpDue } from './common';

/** Pipeline columns: the five stages, with Closed split so skipped rows and partners who said no sit apart. */
const LANES = [
  ['new', 'To contact'], ['sent', 'Sent'], ['replied', 'Replied'], ['call', 'Call booked'],
  ['no', 'Not interested'], ['skip', 'Skipped'], ['closed', 'Other closed'],
];
const saidNo = (r) => /declin|not interested|no$/i.test(String(r[F.status] || '')) ||
  /not interested/i.test(String(r[F.replyType] || '')) || r[F.deal] === 'Not a fit';
function laneOf(r) {
  const s = stage(r[F.status]);
  if (s === 'closed' && /^skip/i.test(String(r[F.status] || ''))) return 'skip';
  if (s === 'closed' || saidNo(r)) return saidNo(r) ? 'no' : 'closed';
  return s;
}

export default function Pipeline({ data, onOpen }) {
  const { rows, today } = data;
  const [seg, setSeg] = useState('');
  const list = seg ? rows.filter((r) => segmentOf(r).key === seg) : rows;
  const present = SEGMENTS.filter((s) => rows.some((r) => segmentOf(r).key === s.key));
  return (
    <div className="view">
      <div className="view-head">
        <div><h1>Pipeline</h1><p className="muted">Every partner by stage. Click a card to open it.</p></div>
        <div className="chips">
          <button className={'chip' + (!seg ? ' on' : '')} onClick={() => setSeg('')}>All</button>
          {present.map((s) => <button key={s.key} className={'chip' + (seg === s.key ? ' on' : '')} onClick={() => setSeg(s.key)}>{s.short}</button>)}
        </div>
      </div>
      <div className="board">
        {LANES.map(([k, label]) => {
          const col = list.filter((r) => laneOf(r) === k);
          if (k === 'closed' && !col.length) return null;
          return (
            <section key={k} className={'lane lane-' + k}>
              <div className="lane-head"><span>{label}</span><b>{col.length}</b></div>
              <div className="lane-body">
                {col.map((r) => {
                  const a = action(r, today);
                  return (
                    <button key={r._row} className={'bcard' + (followUpDue(r, today) ? ' due' : '') + (r[F.bouncedOn] ? ' bounced' : '')} onClick={() => onOpen(r._row, col.map((x) => x._row), label.toLowerCase())}>
                      <span className="strong">{r[F.company]}</span>
                      <span className="bcard-meta"><SegTag row={r} /> {r[F.sentOn] && <span className="muted small">sent {prettyDate(r[F.sentOn])}</span>}</span>
                      {['new', 'sent', 'replied', 'call'].includes(k) && <Tag tone={a.tone}>{a.label}</Tag>}
                      {k === 'skip' && <span className="muted small">{String(r[F.notes] || '').replace(/^skip:?\s*/i, '').split(/[.;]/)[0].slice(0, 70) || 'Skipped'}</span>}
                      {k === 'no' && <span className="muted small">{[r[F.status], r[F.replyType] && r[F.replyType] !== r[F.status] ? r[F.replyType] : ''].filter(Boolean).join(' · ')}</span>}
                      {k === 'closed' && <span className="muted small">{r[F.status]}</span>}
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
