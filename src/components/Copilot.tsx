import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, ChevronRight, RotateCw, Send, Settings as SettingsIcon, Sparkles, Trash2, X } from 'lucide-react';
import { runTurn, GeminiContent, ToolTrace } from '../lib/gemini';
import { PendingAction, ToolCtx } from '../lib/copilot';
import { Rec, Tables, Task } from '../lib/types';
import { createTask, upsertCampaignMeta, changeStage } from '../lib/actions';
import { buildModel, ownerList } from '../lib/analytics';
import { Button, Field, ErrorNote, STAGE_LABEL, cap, fmtDate } from './ui';
import { fmtINR } from './charts';

type ActionState = { a: PendingAction; state: 'open' | 'saving' | 'confirmed' | 'dismissed'; editing?: boolean; note?: string; error?: string; taskId?: string };
interface Msg { id: string; role: 'user' | 'bot'; text: string; traces?: ToolTrace[]; actions?: ActionState[]; model?: string; error?: boolean; retry?: string }

/** Which tables and fields each tool reads, shown as the evidence behind an answer. */
const EVIDENCE: Record<string, string> = {
  describe_data: 'Dataset description: coverage and known gaps',
  get_overview: 'interactions, qualification, opportunities, opportunity_history, targets, payments, campaign_meta, settings',
  get_campaigns: 'campaigns, interactions, qualification, opportunity_history (stage, values), campaign_meta (budget, spend, status, notes), tasks',
  compare_segments: 'interactions, qualification, opportunity_history, brands (industry, owner), campaigns (channel)',
  get_trend: 'Weekly snapshots of interactions, qualification, opportunity_history, targets',
  compare_dates: 'Two snapshots of interactions, qualification, opportunity_history, targets',
  list_opportunities: 'opportunities, opportunity_history (stage, values, effective_at)',
  get_brand: 'brands, contacts, interactions, qualification, opportunity_history',
  get_forecast: 'opportunity_history: open deals and historical stage win rates',
  list_tasks: 'tasks (title, owner_name, due_date, status, campaign_id)',
  get_plan: 'Strategy plan inputs, bets, thresholds, saved scenario and entered bet signals',
  calculate: 'Arithmetic on figures returned by other tools',
};

// Minimal, safe markdown: escape everything first, then add a few tags.
export function md(src: string) {
  const esc = src.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const inline = (s: string) => s.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, '$1<i>$2</i>').replace(/`([^`]+)`/g, '<code>$1</code>');
  const gap = /^\s*(?:[-*•]\s+)?(?:\*\*)?data gap(?:\*\*)?\s*:/i;
  const lines = esc.split('\n'); const out: string[] = []; let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (gap.test(l)) { out.push(`<div class="gap"><b>Data gap:</b> ${inline(l.replace(gap, '').replace(/^\*\*/, '').trim())}</div>`); i++; continue; }
    if (/^\s*\|.*\|\s*$/.test(l)) {
      const rows: string[][] = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) { if (!/^\s*\|[\s:|-]+\|\s*$/.test(lines[i])) rows.push(lines[i].trim().slice(1, -1).split('|').map(c => inline(c.trim()))); i++; }
      out.push('<div class="md-table"><table>' + rows.map((r, ri) => `<tr>${r.map(c => ri === 0 ? `<th>${c}</th>` : `<td>${c}</td>`).join('')}</tr>`).join('') + '</table></div>'); continue;
    }
    if (/^\s*[-*•]\s+/.test(l)) { const items: string[] = []; while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i]) && !gap.test(lines[i])) { items.push(`<li>${inline(lines[i].replace(/^\s*[-*•]\s+/, ''))}</li>`); i++; } out.push(`<ul>${items.join('')}</ul>`); continue; }
    if (/^\s*\d+\.\s+/.test(l)) { const items: string[] = []; while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) { items.push(`<li>${inline(lines[i].replace(/^\s*\d+\.\s+/, ''))}</li>`); i++; } out.push(`<ol>${items.join('')}</ol>`); continue; }
    if (/^#{1,4}\s/.test(l)) { out.push(`<p><b>${inline(l.replace(/^#{1,4}\s/, ''))}</b></p>`); i++; continue; }
    if (l.trim()) out.push(`<p>${inline(l)}</p>`);
    i++;
  }
  return out.join('');
}

let seq = 0;
const newId = () => `msg-${Date.now().toString(36)}-${++seq}`;

export interface CopilotProps {
  tables: Tables; asOf: string; mutate: (recs: Rec[], removed?: string[], msg?: string) => Promise<void>;
  open: boolean; onClose: () => void; onSettings: () => void;
  queued: string | null; clearQueued: () => void;
  pageName: string; pageContext: string; suggestions: string[];
  openTask: (id: string) => void; focusMessage: string | null; clearFocusMessage: () => void; onMessageIds: (ids: string[]) => void;
}

export function Copilot(p: CopilotProps) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [live, setLive] = useState<ToolTrace[]>([]);
  const history = useRef<GeminiContent[]>([]);
  const notes = useRef<string[]>([]);
  const generation = useRef(0);
  const sending = useRef(false);
  const ctxRef = useRef<ToolCtx>({ tables: p.tables, asOf: p.asOf, pageContext: p.pageContext });
  ctxRef.current = { tables: p.tables, asOf: p.asOf, pageContext: p.pageContext };
  const bodyRef = useRef<HTMLDivElement>(null);
  const { queued, clearQueued, focusMessage, clearFocusMessage, onMessageIds, open } = p;

  useEffect(() => { bodyRef.current?.scrollTo(0, bodyRef.current.scrollHeight); }, [msgs.length, live, busy]);
  // A question asked from a page waits until the current reply has finished.
  useEffect(() => { if (queued && !busy) { clearQueued(); send(queued); } }, [queued, busy]); // eslint-disable-line
  useEffect(() => { onMessageIds(msgs.map(m => m.id)); }, [msgs.length]); // eslint-disable-line
  useEffect(() => { if (focusMessage && open) { document.getElementById(focusMessage)?.scrollIntoView({ block: 'center' }); clearFocusMessage(); } }, [focusMessage, open]); // eslint-disable-line

  async function send(text: string, retry = false) {
    const q = text.trim(); if (!q || sending.current) return;
    sending.current = true;
    const gen = generation.current;
    setInput(''); setBusy(true); setLive([]);
    setMsgs(m => (retry ? m.filter(x => !x.error) : [...m, { id: newId(), role: 'user', text: q }]));
    const pendingNotes = notes.current; notes.current = [];
    const prefix = pendingNotes.length ? `(Context since your last answer: ${pendingNotes.join(' ')})\n\n` : '';
    try {
      const r = await runTurn(history.current, prefix + q, () => ctxRef.current, t => { if (gen === generation.current) setLive(t); });
      if (gen !== generation.current) return;
      history.current = r.contents;
      setMsgs(m => [...m, { id: newId(), role: 'bot', text: r.text, traces: r.traces, actions: r.pending.map(a => ({ a, state: 'open' as const })), model: r.model }]);
    } catch (e: any) {
      if (gen !== generation.current) return;
      notes.current = [...pendingNotes, ...notes.current];
      setMsgs(m => [...m, { id: newId(), role: 'bot', text: e?.message || 'Something went wrong.', error: true, retry: q }]);
    } finally { if (gen === generation.current) { sending.current = false; setBusy(false); setLive([]); } }
  }

  const clear = () => {
    if (!confirm('Clear this chat? The conversation and any unconfirmed drafts are removed. Tasks you already created stay.')) return;
    generation.current++; sending.current = false; history.current = []; notes.current = []; setMsgs([]); setBusy(false); setLive([]);
  };

  const patchAction = (mi: string, ai: number, patch: Partial<ActionState>) => setMsgs(m => m.map(x => x.id !== mi ? x : { ...x, actions: x.actions!.map((y, j) => j !== ai ? y : { ...y, ...patch }) }));
  const locks = useRef(new Set<string>());

  async function confirmAction(msg: Msg, ai: number) {
    const key = `${msg.id}:${ai}`;
    if (locks.current.has(key)) return;
    locks.current.add(key);
    const { a } = msg.actions![ai];
    patchAction(msg.id, ai, { state: 'saving', error: undefined });
    try {
      const { tables, asOf } = ctxRef.current;
      let note = '', taskId: string | undefined;
      if (a.kind === 'create_task') {
        const recs = createTask({ ...a.draft, chat_ref: msg.id }, 'ai');
        taskId = recs[0].data.task_id;
        await p.mutate(recs, [], 'Task created from the copilot'); note = `created task "${a.draft.title}"`;
      } else if (a.kind === 'update_campaign') {
        await p.mutate(upsertCampaignMeta(tables, a.campaign_id, a.patch as any), [], 'Campaign updated'); note = `updated ${a.campaign_name} (${JSON.stringify(a.patch)})`;
      } else {
        await p.mutate(changeStage(tables, asOf, a.opportunity_id, a.stage), [], 'Stage updated'); note = `moved ${a.opportunity_name} to ${STAGE_LABEL[a.stage]}`;
      }
      notes.current.push(`The user CONFIRMED and the app ${note}.`);
      patchAction(msg.id, ai, { state: 'confirmed', note, taskId, editing: false });
    } catch (e: any) {
      notes.current.push(`The user tried to confirm an action but saving failed: ${e?.message}. Nothing was changed.`);
      patchAction(msg.id, ai, { state: 'open', error: `Not saved: ${e?.message || 'unknown error'}` });
    } finally { locks.current.delete(key); }
  }
  const dismiss = (msg: Msg, ai: number) => {
    notes.current.push(`The user DISMISSED the proposed ${msg.actions![ai].a.kind.replace('_', ' ')}.`);
    patchAction(msg.id, ai, { state: 'dismissed' });
  };

  const model = buildModel(p.tables, p.asOf);
  const owners = ownerList(model).map(o => o.owner_name);
  const campName = (id?: string | null) => (id ? model.campaignsById.get(id)?.campaign_name || id : 'No campaign');

  function actionCard(msg: Msg, x: ActionState, i: number) {
    const a = x.a;
    const locked = x.state !== 'open';
    const setDraft = (patch: Partial<Task>) => patchAction(msg.id, i, { a: { ...(a as Extract<PendingAction, { kind: 'create_task' }>), draft: { ...(a as any).draft, ...patch } } });
    return (
      <div className={`action-card ${x.state}`} key={i}>
        <span className="eyebrow">{a.kind === 'create_task' ? 'Suggested task' : a.kind === 'update_campaign' ? 'Suggested campaign change' : 'Suggested stage change'}</span>
        {a.kind === 'create_task' ? <>
          {x.editing && !locked ? <Field label="Title" required><input value={a.draft.title} onChange={e => setDraft({ title: e.target.value })} /></Field> : <b>{a.draft.title}</b>}
          <div className="note">{campName(a.draft.campaign_id)}</div>
          {!locked ? <div className="form tight">
            <Field label="Owner">{<select value={a.draft.owner_name || ''} onChange={e => setDraft({ owner_name: e.target.value || null })}><option value="">No owner</option>{[...new Set([...owners, ...(a.draft.owner_name ? [a.draft.owner_name] : [])])].map(o => <option key={o}>{o}</option>)}</select>}</Field>
            <Field label="Due date"><input type="date" value={a.draft.due_date || ''} onChange={e => setDraft({ due_date: e.target.value || null })} /></Field>
            {x.editing && <Field label="Priority"><select value={a.draft.priority} onChange={e => setDraft({ priority: e.target.value as Task['priority'] })}>{['high', 'medium', 'low'].map(v => <option key={v} value={v}>{cap(v)}</option>)}</select></Field>}
          </div> : <div className="note">{a.draft.owner_name || 'No owner'} · due {fmtDate(a.draft.due_date)} · {cap(a.draft.priority)} priority</div>}
        </> : a.kind === 'update_campaign' ? <><b>{a.campaign_name}</b><div className="note">{Object.entries(a.patch).map(([k, v]) => `${cap(k.replace('_inr', ''))}: ${k === 'budget_inr' ? fmtINR(v as number) : v}`).join(' · ')}</div></>
          : <><b>{a.opportunity_name}</b><div className="note">{STAGE_LABEL[a.from_stage as keyof typeof STAGE_LABEL] || a.from_stage} → {STAGE_LABEL[a.stage] || a.stage}</div></>}
        <div className="why">Why: {a.reason}</div>
        <ErrorNote>{x.error}</ErrorNote>
        {x.state === 'open' || x.state === 'saving' ? <div className="row">
          <Button className="small primary" busy={x.state === 'saving'} disabled={a.kind === 'create_task' && !a.draft.title.trim()} onClick={() => confirmAction(msg, i)}>{a.kind === 'create_task' ? 'Create task' : 'Apply change'}</Button>
          {a.kind === 'create_task' && <Button className="small" disabled={locked} onClick={() => patchAction(msg.id, i, { editing: !x.editing })}>{x.editing ? 'Done editing' : 'Edit'}</Button>}
          <Button className="small ghost" disabled={locked} onClick={() => dismiss(msg, i)}>Dismiss</Button>
        </div> : x.state === 'confirmed' ? <div className="done"><Check size={14} />Saved: {x.note}{x.taskId && <button type="button" className="link-btn" onClick={() => p.openTask(x.taskId!)}>View task<ChevronRight size={14} /></button>}</div>
          : <div className="note">Dismissed. Nothing was saved.</div>}
      </div>
    );
  }

  return (
    <aside className="copilot" aria-label="AI copilot" hidden={!p.open}>
      <header>
        <span className="ai-mark"><Sparkles size={16} /></span>
        <div className="grow"><h2>Growth Analyst</h2><div className="note">{p.pageName} · data as of {fmtDate(p.asOf)}</div></div>
        <button type="button" className="icon-btn" title="Copilot settings" aria-label="Copilot settings" onClick={p.onSettings}><SettingsIcon size={16} /></button>
        <button type="button" className="icon-btn" title="Clear chat" aria-label="Clear chat" disabled={!msgs.length} onClick={clear}><Trash2 size={16} /></button>
        <button type="button" className="icon-btn" title="Close copilot (the chat is kept)" aria-label="Close copilot" onClick={p.onClose}><X size={18} /></button>
      </header>
      <div className="chat-body" ref={bodyRef} aria-live="polite">
        {!msgs.length && <div className="chat-intro"><p>Ask about performance, bottlenecks, the forecast, tasks or the plan.</p><p className="note">Numbers come from tool calls on the current data. Nothing is saved until you confirm it.</p></div>}
        {msgs.map(m => (
          <div key={m.id} id={m.id} className="turn">
            {m.error ? <div className="msg failed" role="alert"><AlertTriangle size={16} /><div>{m.text}{m.retry && <div><Button className="small" disabled={busy} onClick={() => send(m.retry!, true)}><RotateCw size={14} />Retry</Button></div>}</div></div>
              : m.role === 'bot' ? <div className="msg bot" dangerouslySetInnerHTML={{ __html: md(m.text) }} /> : <div className="msg user">{m.text}</div>}
            {!!m.traces?.length && <details className="evidence"><summary>Evidence: {m.traces.length} data {m.traces.length === 1 ? 'lookup' : 'lookups'}{m.traces.some(t => !t.ok) ? ' (one failed)' : ''}</summary>
              <ul>{m.traces.map((t, j) => <li key={j}><b>{t.name}</b> <span className={t.ok ? 'note' : 'down'}>{t.summary}</span><div className="note">{EVIDENCE[t.name] || 'App data'}</div>
                {t.args && Object.keys(t.args).length > 0 && <code>{JSON.stringify(t.args)}</code>}</li>)}</ul>{m.model && <div className="note">Model: {m.model}</div>}</details>}
            {m.actions?.map((x, j) => actionCard(m, x, j))}
          </div>))}
        {busy && <div className="msg bot thinking"><span className="dots" aria-hidden><i /><i /><i /></span><span className="note">Analysing{live.length ? `: ${live.map(t => t.name).join(', ')}` : ''}</span></div>}
      </div>
      <footer>
        <div className="suggest">{p.suggestions.map(q => <button type="button" key={q} disabled={busy} onClick={() => send(q)}>{q}</button>)}</div>
        <div className="composer">
          <textarea rows={2} placeholder="Ask the copilot" aria-label="Message" value={input} onChange={e => setInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (!busy) send(input); } }} />
          <Button className="primary icon" disabled={busy || !input.trim()} onClick={() => send(input)} aria-label="Send" title={busy ? 'Waiting for the current reply' : input.trim() ? 'Send' : 'Type a question first'}><Send size={16} /></Button>
        </div>
        <div className="note">Enter to send · Shift+Enter for a new line</div>
      </footer>
    </aside>
  );
}
