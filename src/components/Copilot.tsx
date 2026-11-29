import { useEffect, useRef, useState } from 'react';
import { runTurn, GeminiContent, ToolTrace, getUserKey, setUserKey } from '../lib/gemini';
import { PendingAction, SUGGESTED_QUESTIONS, ToolCtx } from '../lib/copilot';
import { Rec, Tables } from '../lib/types';
import { createTask, upsertCampaignMeta, changeStage } from '../lib/actions';

interface Msg { role: 'user' | 'bot'; text: string; traces?: ToolTrace[]; actions?: { a: PendingAction; state: 'open' | 'confirmed' | 'dismissed'; note?: string }[]; model?: string; error?: boolean }

// Minimal, safe markdown: escape everything first, then add a few tags.
function md(src: string) {
  const esc = src.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const inline = (s: string) => s.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, '$1<i>$2</i>').replace(/`([^`]+)`/g, '<code>$1</code>');
  const lines = esc.split('\n'); const out: string[] = []; let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (/^\s*\|.*\|\s*$/.test(l)) {
      const rows: string[][] = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) { if (!/^\s*\|[\s:|-]+\|\s*$/.test(lines[i])) rows.push(lines[i].trim().slice(1, -1).split('|').map(c => inline(c.trim()))); i++; }
      out.push('<table>' + rows.map((r, ri) => `<tr>${r.map(c => ri === 0 ? `<th>${c}</th>` : `<td>${c}</td>`).join('')}</tr>`).join('') + '</table>'); continue;
    }
    if (/^\s*[-*•]\s+/.test(l)) { const items: string[] = []; while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) { items.push(`<li>${inline(lines[i].replace(/^\s*[-*•]\s+/, ''))}</li>`); i++; } out.push(`<ul>${items.join('')}</ul>`); continue; }
    if (/^\s*\d+\.\s+/.test(l)) { const items: string[] = []; while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) { items.push(`<li>${inline(lines[i].replace(/^\s*\d+\.\s+/, ''))}</li>`); i++; } out.push(`<ol>${items.join('')}</ol>`); continue; }
    if (/^#{1,4}\s/.test(l)) { out.push(`<p><b>${inline(l.replace(/^#{1,4}\s/, ''))}</b></p>`); i++; continue; }
    if (l.trim()) out.push(`<p>${inline(l)}</p>`);
    i++;
  }
  return out.join('');
}

function describe(a: PendingAction) {
  if (a.kind === 'create_task') return <><b>Create task:</b> {a.draft.title}<div className="note">{[a.draft.owner_name, a.draft.due_date && `due ${a.draft.due_date}`, a.draft.priority && `${a.draft.priority} priority`, a.draft.campaign_id].filter(Boolean).join(' · ')}</div></>;
  if (a.kind === 'update_campaign') return <><b>Update campaign:</b> {a.campaign_name} → {Object.entries(a.patch).map(([k, v]) => `${k}: ${v}`).join(', ')}</>;
  return <><b>Change stage:</b> {a.opportunity_name}: {a.from_stage} → {a.stage}</>;
}

export function Copilot({ tables, asOf, mutate, queued, clearQueued, onClose }: { tables: Tables; asOf: string; mutate: (recs: Rec[], removed?: string[], msg?: string) => Promise<void>; queued: string | null; clearQueued: () => void; onClose: () => void }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [live, setLive] = useState<ToolTrace[]>([]);
  const [showKey, setShowKey] = useState(false);
  const [key, setKey] = useState(getUserKey());
  const history = useRef<GeminiContent[]>([]);
  const notes = useRef<string[]>([]);
  const ctxRef = useRef<ToolCtx>({ tables, asOf });
  ctxRef.current = { tables, asOf };
  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => { bodyRef.current?.scrollTo(0, bodyRef.current.scrollHeight); }, [msgs, live]);
  useEffect(() => { if (queued && !busy) { send(queued); clearQueued(); } }, [queued]); // eslint-disable-line

  async function send(text: string) {
    const q = text.trim(); if (!q || busy) return;
    setInput(''); setBusy(true); setLive([]);
    setMsgs(m => [...m, { role: 'user', text: q }]);
    const prefix = notes.current.length ? `(Context since your last answer: ${notes.current.join(' ')})\n\n` : '';
    notes.current = [];
    try {
      const r = await runTurn(history.current, prefix + q, () => ctxRef.current, t => setLive(t));
      history.current = r.contents;
      setMsgs(m => [...m, { role: 'bot', text: r.text, traces: r.traces, actions: r.pending.map(a => ({ a, state: 'open' as const })), model: r.model }]);
    } catch (e: any) {
      setMsgs(m => [...m, { role: 'bot', text: e.message || 'Something went wrong.', error: true }]);
    } finally { setBusy(false); setLive([]); }
  }

  async function decide(mi: number, ai: number, ok: boolean) {
    const item = msgs[mi].actions![ai]; const a = item.a;
    let note = '';
    if (ok) {
      try {
        const t = ctxRef.current.tables;
        if (a.kind === 'create_task') { await mutate(createTask(a.draft, 'ai'), [], 'Task created from the copilot'); note = `created task "${a.draft.title}"`; }
        if (a.kind === 'update_campaign') { await mutate(upsertCampaignMeta(t, a.campaign_id, a.patch as any), [], 'Campaign updated'); note = `updated ${a.campaign_name} (${JSON.stringify(a.patch)})`; }
        if (a.kind === 'change_stage') { await mutate(changeStage(t, ctxRef.current.asOf, a.opportunity_id, a.stage), [], 'Stage updated'); note = `moved ${a.opportunity_name} to ${a.stage}`; }
        notes.current.push(`The user CONFIRMED and the app ${note}.`);
      } catch (e: any) { note = `failed: ${e.message}`; notes.current.push(`The user tried to confirm an action but it failed: ${e.message}.`); }
    } else notes.current.push(`The user DISMISSED the proposed ${a.kind.replace('_', ' ')}.`);
    setMsgs(m => m.map((x, i) => i !== mi ? x : { ...x, actions: x.actions!.map((y, j) => j !== ai ? y : { ...y, state: ok ? 'confirmed' : 'dismissed', note }) }));
  }

  return (
    <aside className="chat" aria-label="AI copilot">
      <div className="chat-head"><div><h2>AI Growth Analyst</h2><div className="note">Answers from your live data as of {asOf}</div></div><span className="spacer" />
        <button className="small ghost" title="API key settings" onClick={() => setShowKey(s => !s)}>⚙</button>
        <button className="small ghost" onClick={() => { history.current = []; notes.current = []; setMsgs([]); }}>New chat</button>
        <button className="small ghost" onClick={onClose} aria-label="Close copilot">✕</button></div>
      {showKey && <div className="chat-foot" style={{ borderTop: 'none', borderBottom: '1px solid var(--line)' }}>
        <div className="note">The copilot uses the server's Gemini key. If none is set, paste your own free key from Google AI Studio. It stays in this browser only.</div>
        <div className="row"><input style={{ flex: 1 }} type="password" placeholder="Gemini API key (optional)" value={key} onChange={e => setKey(e.target.value)} /><button className="small" onClick={() => { setUserKey(key.trim()); setShowKey(false); }}>Save</button></div></div>}
      <div className="chat-body" ref={bodyRef}>
        {!msgs.length && <div className="note">Ask about performance, bottlenecks, the forecast, tasks or the plan. Every number comes from tool calls on the current data, and you confirm any change before it's made.</div>}
        {msgs.map((m, i) => (
          <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div className={`msg ${m.role}`} style={m.error ? { background: 'var(--bad-bg)', color: 'var(--bad)' } : undefined}>
              {m.role === 'bot' && !m.error ? <div dangerouslySetInnerHTML={{ __html: md(m.text) }} /> : m.text}</div>
            {m.traces && m.traces.length > 0 && <div className="trace">Data used: {m.traces.map((t, j) => <span key={j} className={t.ok ? '' : 'err'} title={JSON.stringify(t.args)}>{t.name}{t.ok ? '' : ' ✕'}</span>)}{m.model && <span>{m.model}</span>}</div>}
            {m.actions?.map((x, j) => (
              <div className="action-card" key={j}>{describe(x.a)}<div className="why">Why: {x.a.reason}</div>
                {x.state === 'open' ? <div className="row"><button className="small primary" onClick={() => decide(i, j, true)}>Confirm</button><button className="small" onClick={() => decide(i, j, false)}>Dismiss</button></div>
                  : <div className="note">{x.state === 'confirmed' ? `✓ Done: ${x.note}` : 'Dismissed'}</div>}
              </div>))}
          </div>))}
        {busy && <div className="msg bot"><span className="note">Analysing{live.length ? `: ${live.map(t => t.name).join(', ')}` : '…'}</span></div>}
      </div>
      <div className="chat-foot">
        {!msgs.length && <div className="suggest">{SUGGESTED_QUESTIONS.map(q => <button key={q} onClick={() => send(q)}>{q}</button>)}</div>}
        <textarea placeholder="Ask the copilot…" value={input} onChange={e => setInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(input); } }} aria-label="Message" />
        <div className="row"><span className="note">Enter to send · Shift+Enter for a new line</span><span className="spacer" /><button className="primary" disabled={busy || !input.trim()} onClick={() => send(input)}>Send</button></div>
      </div>
    </aside>
  );
}
