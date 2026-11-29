import { useEffect, useState } from 'react';
import { Plus, Sparkles } from 'lucide-react';
import { createTask, updateTask, deleteTask } from '../lib/actions';
import { ownerList, addDays, funnel } from '../lib/analytics';
import { Task } from '../lib/types';
import { fmtMoney } from '../components/charts';
import { PageProps, Card, Button, DataTable, Drawer, Field, Empty, ErrorNote, Badge, Segmented, useAction, TASK_STATUSES, TASK_STATUS_LABEL, cap, fmtDate } from '../components/ui';

const PRIORITIES: Task['priority'][] = ['high', 'medium', 'low'];

export function Tasks(props: PageProps & { actor: string; focusTask: string | null; clearFocus: () => void; openChatMessage: (id: string) => void; hasChatMessage: (id: string) => boolean }) {
  const { d, tables, asOf, mutate, focusTask, clearFocus, openChatMessage, hasChatMessage } = props;
  const owners = ownerList(d.model);
  const campaigns = [...d.model.campaignsById.values()];
  const [view, setView] = useState<'table' | 'board'>('table');
  const [f, setF] = useState({ status: 'open', owner: '', campaign: '', q: '' });
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const act = useAction();
  const change = (id: string, patch: Partial<Task>) => act.run(() => mutate(updateTask(tables, id, patch), [], 'Task saved'));
  const all = tables.tasks.map(r => r.data as Task);
  const match = (t: Task) => (!f.owner || t.owner_name === f.owner) && (!f.campaign || t.campaign_id === f.campaign) && (!f.q || t.title.toLowerCase().includes(f.q.toLowerCase()));
  const rows = all.filter(t => match(t) && (f.status === 'all' || (f.status === 'open' ? t.status !== 'done' : t.status === f.status)));
  const overdue = (t: Task) => t.status !== 'done' && !!t.due_date && t.due_date < asOf;
  const campName = (id?: string | null) => (id ? d.model.campaignsById.get(id)?.campaign_name || id : '—');

  // A link to a specific task shows every status so the task is always visible.
  useEffect(() => { if (focusTask) { setView('table'); setF({ status: 'all', owner: '', campaign: '', q: all.find(t => t.task_id === focusTask)?.title || '' }); clearFocus(); } }, [focusTask]); // eslint-disable-line

  const source = (t: Task) => t.source === 'ai'
    ? (t.chat_ref && hasChatMessage(t.chat_ref)
      ? <button type="button" className="badge ai link" onClick={() => openChatMessage(t.chat_ref!)} title="Show the chat message that drafted this task"><Sparkles size={12} />AI, confirmed</button>
      : <Badge tone="ai" title="Drafted by the copilot and confirmed by a person. The chat it came from has been cleared."><Sparkles size={12} />AI, confirmed</Badge>)
    : t.source === 'simulated' ? <Badge tone="plain">Simulated</Badge> : <Badge tone="plain">Manual</Badge>;
  const select = (t: Task, label: string, value: string, options: [string, string][], patch: (v: string) => Partial<Task>) =>
    <select aria-label={`${label}: ${t.title}`} value={value} disabled={act.busy} onChange={e => change(t.task_id, patch(e.target.value))}>{options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>;
  const statusOptions = TASK_STATUSES.map(s => [s, TASK_STATUS_LABEL[s]] as [string, string]);
  const ownerOptions: [string, string][] = [['', 'No owner'], ...owners.map(o => [o.owner_name, o.owner_name] as [string, string])];

  return (
    <div className="page">
      <ErrorNote>{act.error}</ErrorNote>
      <Card title={`Tasks (${view === 'board' ? all.filter(match).length : rows.length})`} sub={`Overdue is judged against the snapshot date, ${fmtDate(asOf)}.`}
        actions={<><Segmented label="View" value={view} options={[['table', 'Table'], ['board', 'Board']]} onChange={setView} /><Button className="primary" onClick={() => setAdding(true)}><Plus size={16} />Add task</Button></>}>
        <div className="filters">
          <input type="search" placeholder="Search title" aria-label="Search tasks" value={f.q} onChange={e => setF({ ...f, q: e.target.value })} />
          {view === 'table' && <select aria-label="Status filter" value={f.status} onChange={e => setF({ ...f, status: e.target.value })}><option value="open">Not done</option><option value="all">All statuses</option>{statusOptions.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}
          <select aria-label="Owner filter" value={f.owner} onChange={e => setF({ ...f, owner: e.target.value })}><option value="">All owners</option>{owners.map(o => <option key={o.owner_id}>{o.owner_name}</option>)}</select>
          <select aria-label="Campaign filter" value={f.campaign} onChange={e => setF({ ...f, campaign: e.target.value })}><option value="">All campaigns</option>{campaigns.map(c => <option key={c.sponsor_campaign_id} value={c.sponsor_campaign_id}>{c.campaign_name}</option>)}</select>
        </div>
        {view === 'table' ? (
          <DataTable rows={rows} rowKey={t => t.task_id} rowClass={t => (overdue(t) ? 'is-overdue' : '')} initialSort={{ key: 'due', dir: 1 }}
            empty={<Empty action={<Button className="small" onClick={() => setAdding(true)}>Add a task</Button>}>No task matches these filters.</Empty>}
            columns={[
              { key: 'title', label: 'Task', sort: t => t.title, render: t => <div className="task-title"><button type="button" className="link-title" onClick={() => setEditing(t.task_id)} title="Edit this task">{t.title}</button><div className="note">{t.campaign_id ? campName(t.campaign_id) : 'No campaign'}</div>{t.reason && <div className="note">Why: {t.reason}</div>}{t.description && <div className="note">{t.description}</div>}</div> },
              { key: 'owner', label: 'Owner', sort: t => t.owner_name, render: t => select(t, 'Owner', t.owner_name || '', t.owner_name && !owners.some(o => o.owner_name === t.owner_name) ? [...ownerOptions, [t.owner_name, t.owner_name]] : ownerOptions, v => ({ owner_name: v || null })) },
              { key: 'due', label: 'Due', sort: t => t.due_date, render: t => <><input type="date" aria-label={`Due: ${t.title}`} value={t.due_date || ''} onChange={e => change(t.task_id, { due_date: e.target.value || null })} />{overdue(t) && <div><Badge tone="bad">Overdue</Badge></div>}</> },
              { key: 'priority', label: 'Priority', sort: t => PRIORITIES.indexOf(t.priority), render: t => select(t, 'Priority', t.priority, PRIORITIES.map(p => [p, cap(p)]), v => ({ priority: v as Task['priority'] })) },
              { key: 'status', label: 'Status', sort: t => TASK_STATUSES.indexOf(t.status), render: t => select(t, 'Status', t.status, statusOptions, v => ({ status: v as Task['status'] })) },
              { key: 'source', label: 'Source', sort: t => t.source, render: source },
            ]} />
        ) : (
          <div className="board">
            {TASK_STATUSES.map(s => { const items = all.filter(t => match(t) && t.status === s).sort((a, b) => (a.due_date || '9').localeCompare(b.due_date || '9')); return (
              <div className={`column ${over === s ? 'drop' : ''}`} key={s}
                onDragOver={e => { e.preventDefault(); setOver(s); }} onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null); }}
                onDrop={e => { e.preventDefault(); setOver(null); const t = all.find(x => x.task_id === drag); if (t && t.status !== s) change(t.task_id, { status: s }); setDrag(null); }}>
                <h3>{TASK_STATUS_LABEL[s]} <span className="muted">{items.length}</span></h3>
                {!items.length && <p className="note">Drop a task here.</p>}
                {items.map(t => <article className={`tile draggable ${overdue(t) ? 'is-overdue' : ''}`} key={t.task_id} draggable onDragStart={e => { e.dataTransfer.setData('text/plain', t.task_id); setDrag(t.task_id); }} onDragEnd={() => { setDrag(null); setOver(null); }}>
                  <button type="button" className="link-title" onClick={() => setEditing(t.task_id)} title="Edit this task">{t.title}</button><span className="note">{t.owner_name || 'No owner'} · {campName(t.campaign_id)}</span>
                  <div className="row"><Badge tone={overdue(t) ? 'bad' : 'idle'}>{overdue(t) ? 'Overdue ' : 'Due '}{fmtDate(t.due_date)}</Badge>{source(t)}</div>
                  {select(t, 'Move', t.status, statusOptions, v => ({ status: v as Task['status'] }))}
                </article>)}
              </div>); })}
          </div>)}
      </Card>

      <Card title="Team load" sub="Where owner time goes against where deals come from. The deck asks to watch meetings per owner.">
        <DataTable rows={d.owners} rowKey={o => o.owner_id} empty={<Empty>No owners on this date.</Empty>}
          columns={[
            { key: 'owner', label: 'Owner', sort: o => o.owner_name, render: o => o.owner_name },
            { key: 'brands', label: 'Brands owned', num: true, sort: o => o.brands_owned, render: o => o.brands_owned },
            { key: 'meet', label: 'Meetings', num: true, sort: o => funnel(d.model, { ownerIds: [o.owner_id] }).meeting_brands, render: o => funnel(d.model, { ownerIds: [o.owner_id] }).meeting_brands },
            { key: 'conf', label: 'Confirmed', num: true, sort: o => o.confirmed, render: o => o.confirmed },
            { key: 'value', label: 'Confirmed value', num: true, sort: o => o.confirmed_value_inr, render: o => fmtMoney(o.confirmed_value_inr) },
            { key: 'open', label: 'Open deals', num: true, sort: o => o.open_opportunities, render: o => o.open_opportunities },
            { key: 'stalled', label: 'Stalled', num: true, sort: o => o.stalled_open, render: o => o.stalled_open },
            { key: 'tasks', label: 'Open tasks', num: true, sort: o => o.open_tasks, render: o => o.open_tasks },
            { key: 'over', label: 'Overdue', num: true, sort: o => o.overdue_tasks, render: o => (o.overdue_tasks ? <Badge tone="bad">{o.overdue_tasks}</Badge> : 0) },
          ]} />
      </Card>
      {adding && <TaskDrawer {...props} onClose={() => setAdding(false)} />}
      {editing && all.some(t => t.task_id === editing) && <TaskDrawer key={editing} {...props} task={all.find(t => t.task_id === editing)} onClose={() => setEditing(null)} />}
    </div>
  );
}

function TaskDrawer({ d, tables, asOf, mutate, actor, task, onClose }: PageProps & { actor: string; task?: Task; onClose: () => void }) {
  const owners = ownerList(d.model);
  const [f, setF] = useState({ title: task?.title || '', campaign_id: task?.campaign_id || '', owner_name: task ? task.owner_name || '' : owners[0]?.owner_name || '',
    due_date: task ? task.due_date || '' : addDays(asOf, 7), priority: (task?.priority || 'medium') as Task['priority'], description: task?.description || '' });
  const act = useAction();
  const save = () => act.run(async () => {
    const fields = { ...f, title: f.title.trim(), campaign_id: f.campaign_id || null, due_date: f.due_date || null, owner_name: f.owner_name || null };
    if (task) await mutate(updateTask(tables, task.task_id, fields), [], 'Task saved');
    else await mutate(createTask(fields, 'user'), [], 'Task created');
    onClose();
  });
  const remove = () => {
    if (!task || !confirm(`Delete the task "${task.title}"? This cannot be undone.`)) return;
    act.run(async () => { const { removed, log } = deleteTask(tables, task.task_id, actor); await mutate(log, removed, 'Task deleted'); onClose(); });
  };
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <Drawer title={task ? 'Edit task' : 'Add task'} sub={task?.reason ? `Why: ${task.reason}` : undefined} onClose={onClose}
      footer={<>{task && <Button className="danger" busy={act.busy} onClick={remove}>Delete task</Button>}<span className="spacer" /><Button onClick={onClose}>Cancel</Button><Button className="primary" busy={act.busy} disabled={!f.title.trim()} title={f.title.trim() ? undefined : 'A task needs a title'} onClick={save}>{task ? 'Save task' : 'Add task'}</Button></>}>
      <div className="form">
        <Field label="Title" required wide><input value={f.title} onChange={set('title')} /></Field>
        <Field label="Campaign"><select value={f.campaign_id} onChange={set('campaign_id')}><option value="">None</option>{[...d.model.campaignsById.values()].map(c => <option key={c.sponsor_campaign_id} value={c.sponsor_campaign_id}>{c.campaign_name}</option>)}</select></Field>
        <Field label="Owner"><select value={f.owner_name} onChange={set('owner_name')}><option value="">No owner</option>{owners.map(o => <option key={o.owner_id}>{o.owner_name}</option>)}</select></Field>
        <Field label="Due date"><input type="date" value={f.due_date} onChange={set('due_date')} /></Field>
        <Field label="Priority"><select value={f.priority} onChange={set('priority')}>{PRIORITIES.map(p => <option key={p} value={p}>{cap(p)}</option>)}</select></Field>
        <Field label="Details" wide><textarea rows={3} value={f.description} onChange={set('description')} /></Field>
      </div>
      <ErrorNote>{act.error}</ErrorNote>
    </Drawer>
  );
}
