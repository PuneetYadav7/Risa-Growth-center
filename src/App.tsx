import { useEffect, useMemo, useRef, useState } from 'react';
import { CheckSquare, Database, Filter, Handshake, LayoutDashboard, Megaphone, PanelLeftClose, PanelLeftOpen, RefreshCw, Settings as SettingsIcon, Sparkles, Wallet, AlertTriangle } from 'lucide-react';
import { createStore, Store } from './lib/store';
import { Tables, Rec } from './lib/types';
import { applyRecs, activityFor } from './lib/actions';
import { dashboard, ownerList, DEFAULT_AS_OF, HISTORY_START } from './lib/analytics';
import { AIM, PlanCase, PlanInputs, PLAN_CASE_LABEL } from './lib/plan';
import { Copilot } from './components/Copilot';
import { Button, Segmented, PageId, PageProps, ErrorNote } from './components/ui';
import { Overview } from './pages/Overview';
import { Funnel } from './pages/Funnel';
import { Pipeline } from './pages/Pipeline';
import { Campaigns } from './pages/Campaigns';
import { CampaignDrawer } from './pages/CampaignDrawer';
import { Tasks } from './pages/Tasks';
import { Budget } from './pages/Budget';
import { DataPage } from './pages/DataPage';
import { Settings } from './pages/Settings';

const PAGES: { id: PageId; label: string; desc: string; icon: typeof Filter; questions: string[] }[] = [
  { id: 'overview', label: 'Overview', desc: 'Targets, cash and what needs attention', icon: LayoutDashboard, questions: ['Are we on track for our partnership target?', 'How much cash have we actually collected?', 'How are we doing?'] },
  { id: 'funnel', label: 'Funnel', desc: 'Prospects to cash, and where brands drop off', icon: Filter, questions: ["What's our biggest funnel bottleneck and why?", 'What should we do about it?', 'How do warm and cold channels compare?'] },
  { id: 'pipeline', label: 'Pipeline', desc: 'Deals, stage changes and payments', icon: Handshake, questions: ['Which open deals are stalled, and what should we do this week?', 'Which confirmed deals have no advance recorded?', 'What is the forecast from open deals?'] },
  { id: 'campaigns', label: 'Campaigns', desc: 'Results and scale, change or stop decisions', icon: Megaphone, questions: ['Which campaigns should we scale, change or stop, and why?', 'Which campaign has the lowest cost per partner?', 'Why is Brand Leader LinkedIn not converting?'] },
  { id: 'tasks', label: 'Tasks', desc: 'Owners, deadlines and action items', icon: CheckSquare, questions: ['Which tasks are overdue and who owns them?', 'Who has the most open work?', 'Draft a task for the most urgent problem.'] },
  { id: 'budget', label: 'Budget & Scenarios', desc: 'Spend, plan scenarios and the five bets', icon: Wallet, questions: ['What if renewals come in at 60% instead of 70%?', 'Which bet rules are tripped right now?', 'If we move ₹20,000 from the worst campaign to the best, how many more partners?', 'Are we on track for the stretch target?'] },
  { id: 'data', label: 'Data & Assumptions', desc: 'Sources, assumptions, records and activity', icon: Database, questions: ['What can this data not tell us?', 'Which numbers are assumptions?', "What did competitors spend on sponsorship?"] },
  { id: 'settings', label: 'Settings', desc: 'Appearance, identity and keys', icon: SettingsIcon, questions: ['What data do you have access to?', 'How are we doing?', 'What should the team do this week?'] },
];

const pref = {
  get: (k: string, fallback: string) => { try { return localStorage.getItem(`risa-ui:${k}`) ?? fallback; } catch { return fallback; } },
  set: (k: string, v: string) => { try { localStorage.setItem(`risa-ui:${k}`, v); } catch { /* private window */ } },
};
const usePref = <T extends string>(k: string, fallback: T) => {
  const [v, setV] = useState<T>(() => pref.get(k, fallback) as T);
  return [v, (x: T) => { setV(x); pref.set(k, x); }] as const;
};
const pageFromHash = (): PageId => PAGES.find(p => `#/${p.id}` === location.hash)?.id || 'overview';
const narrow = () => window.matchMedia('(max-width: 1023px)').matches;

export default function App() {
  const store = useRef<Store>(createStore());
  const [tables, setTables] = useState<Tables | null>(null);
  const tablesRef = useRef<Tables | null>(null);
  const [error, setError] = useState('');
  const [asOf, setAsOf] = useState(DEFAULT_AS_OF);
  const [page, setPage] = useState<PageId>(pageFromHash);
  const [theme, setTheme] = usePref<'light' | 'dark'>('theme', 'light');
  const [collapsed, setCollapsed] = usePref<'yes' | 'no'>('sidebar', 'no');
  const [chatPref, setChatPref] = usePref<'open' | 'closed'>('copilot', 'open');
  const [chatOpen, setChatOpenState] = useState(() => !narrow() && chatPref === 'open');
  const [actor, setActor] = usePref<string>('actor', 'Riya Kapoor');
  const [planCase, setPlanCase] = usePref<PlanCase>('plan-case', 'floor');
  const [queued, setQueued] = useState<string | null>(null);
  const [toast, setToast] = useState('');
  const [version, setVersion] = useState(0);
  const [chatVersion, setChatVersion] = useState(0);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [campaignId, setCampaignId] = useState<string | null>(null);
  const [focusTask, setFocusTask] = useState<string | null>(null);
  const [focusMessage, setFocusMessage] = useState<string | null>(null);
  const [messageIds, setMessageIds] = useState<string[]>([]);
  const [scenario, setScenario] = useState<PlanInputs>({ ...AIM });

  const setChatOpen = (v: boolean) => { setChatOpenState(v); if (!narrow()) setChatPref(v ? 'open' : 'closed'); };
  const adopt = (t: Tables) => {
    tablesRef.current = t; setTables(t); setUpdatedAt(new Date());
    setScenario({ ...AIM, ...(t.settings.find(r => r.data.key === 'plan_scenario')?.data.inputs || {}) });
  };
  const load = () => { setError(''); store.current.load().then(adopt).catch(e => setError(`Could not load data: ${e.message}`)); };
  useEffect(load, []); // eslint-disable-line
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(''), 2500); return () => clearTimeout(t); }, [toast]);
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  useEffect(() => { const f = () => setPage(pageFromHash()); window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);

  const goto = (p: PageId) => { setCampaignId(null); setPage(p); location.hash = `/${p}`; document.querySelector('.content')?.scrollTo(0, 0); if (narrow()) setChatOpenState(false); };

  /** Single write path: applies the change, logs it, persists it, and rolls back if storage fails. */
  const mutate = async (recs: Rec[], removed: string[] = [], msg?: string) => {
    const before = tablesRef.current;
    if (!before) return;
    const all = [...recs, ...activityFor(before, recs, actor)];
    const next = applyRecs(before, all, removed);
    tablesRef.current = next; setTables(next);
    try {
      if (all.length) await store.current.upsert(all);
      if (removed.length) await store.current.remove(removed);
      setUpdatedAt(new Date()); setError('');
      if (msg) setToast(`${msg}`);
    } catch (e: any) {
      // Show what storage really holds; fall back to the state before this change.
      let actual = before;
      try { actual = await store.current.load(); } catch { /* storage unreachable */ }
      tablesRef.current = actual; setTables(actual);
      setError(`Not saved: ${e.message}`);
      throw new Error(`Could not save. ${e.message}`);
    }
  };
  const reset = async () => {
    const t = await store.current.reset();
    adopt(t); setVersion(v => v + 1); setChatVersion(v => v + 1); setCampaignId(null); setMessageIds([]); setToast('Original data restored');
  };
  const reload = async () => {
    setRefreshing(true);
    try { adopt(await store.current.load()); setVersion(v => v + 1); setError(''); setToast('Reloaded from storage'); }
    catch (e: any) { setError(`Could not reload: ${e.message}`); }
    finally { setRefreshing(false); }
  };

  const d = useMemo(() => (tables ? dashboard(tables, asOf) : null), [tables, asOf]);
  const meta = PAGES.find(p => p.id === page)!;

  if (!tables || !d) return (
    <div className="boot">{error ? <div><ErrorNote>{error}</ErrorNote><Button className="primary" onClick={load}>Try again</Button></div>
      : <div className="skeleton" role="status" aria-label="Loading the sponsorship data"><i /><i /><i /><i /><i /></div>}</div>);

  const ask = (q: string) => { setChatOpen(true); setQueued(q); };
  const props: PageProps = { d, tables, asOf, mutate, ask, goto, planCase, openCampaign: setCampaignId };
  const owners = ownerList(d.model).map(o => o.owner_name);
  const event = tables.event[0]?.data;
  const daysToFest = event ? Math.ceil((Date.parse(String(event.event_starts_at).slice(0, 10)) - Date.parse(asOf)) / 86400000) : null;
  const selected = campaignId ? d.model.campaignsById.get(campaignId) : null;
  const pageContext = `Page: ${meta.label}. ${meta.desc}.${selected ? ` The user has campaign "${selected.campaign_name}" (ID ${campaignId}) open.` : ''} Plan case selected in the top bar: ${PLAN_CASE_LABEL[planCase]}.${page === 'budget' && JSON.stringify(scenario) !== JSON.stringify(AIM) ? ` The user's on-screen plan scenario inputs are ${JSON.stringify(scenario)} (pass the differences to get_plan as overrides).` : ''}`;
  const suggestions = selected ? [`Diagnose ${selected.campaign_name}`, 'What should we do about this campaign?', 'Draft a task for this campaign'] : meta.questions;

  return (
    <div className={`shell ${collapsed === 'yes' ? 'nav-collapsed' : ''} ${chatOpen ? 'chat-open' : ''}`}>
      <nav className="sidebar" aria-label="Sections">
        <div className="brand"><span className="logo" aria-hidden>CF</span><div><b>CampusFest</b><small>Sponsorship · Mumbai</small></div></div>
        {PAGES.map(p => <button type="button" key={p.id} className={page === p.id ? 'active' : ''} aria-current={page === p.id ? 'page' : undefined} title={p.label} onClick={() => goto(p.id)}><p.icon size={18} /><span>{p.label}</span></button>)}
        <div className="spacer" />
        <div className="side-foot">
          <div className="countdown">{daysToFest != null && daysToFest > 0 ? <><b>{daysToFest}</b><span>days to CampusFest 2025</span></> : <span>CampusFest 2025 ran 12–13 Apr 2025</span>}</div>
          <label className="actor">Acting as<select value={actor} onChange={e => setActor(e.target.value)}>{owners.map(o => <option key={o}>{o}</option>)}</select></label>
        </div>
        <button type="button" className="collapse" onClick={() => setCollapsed(collapsed === 'yes' ? 'no' : 'yes')} title={collapsed === 'yes' ? 'Expand sidebar' : 'Collapse sidebar'}>{collapsed === 'yes' ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}<span>Collapse</span></button>
      </nav>

      <div className="main">
        <header className="topbar">
          <div className="page-title"><h1>{meta.label}</h1><p>{meta.desc}</p></div>
          <label className="inline">Snapshot<input type="date" min={HISTORY_START} max={DEFAULT_AS_OF} value={asOf}
            onChange={e => { const v = e.target.value; if (v) setAsOf(v < HISTORY_START ? HISTORY_START : v > DEFAULT_AS_OF ? DEFAULT_AS_OF : v); }} /></label>
          {asOf !== DEFAULT_AS_OF && <Button className="small" onClick={() => setAsOf(DEFAULT_AS_OF)}>Latest</Button>}
          <span title="Switches the next-edition plan targets on Overview, Funnel and Budget. 2025 goals do not change."><Segmented label="Plan target" value={planCase} options={[['floor', 'Base'], ['aim', 'Stretch']]} onChange={setPlanCase} /></span>
          <span className="updated" title={`Last updated. Changes are saved ${store.current.mode === 'supabase' ? 'to Supabase' : 'in this browser'}.`}>Updated {updatedAt?.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</span>
          <button type="button" className="icon-btn" onClick={reload} disabled={refreshing} aria-label="Refresh data" title="Reload from storage"><RefreshCw size={16} className={refreshing ? 'spin' : ''} /></button>
          <Button className={`ai-toggle ${chatOpen ? 'on' : ''}`} onClick={() => setChatOpen(!chatOpen)} aria-pressed={chatOpen}><Sparkles size={16} />Copilot</Button>
        </header>
        <main className="content">
          {error && <div className="banner" role="alert"><AlertTriangle size={16} /><span className="grow">{error}</span><Button className="small" onClick={() => setError('')}>Dismiss</Button></div>}
          {page === 'overview' && <Overview {...props} />}
          {page === 'funnel' && <Funnel {...props} />}
          {page === 'pipeline' && <Pipeline key={version} {...props} />}
          {page === 'campaigns' && <Campaigns key={version} {...props} />}
          {page === 'tasks' && <Tasks key={version} {...props} actor={actor} focusTask={focusTask} clearFocus={() => setFocusTask(null)} hasChatMessage={id => messageIds.includes(id)} openChatMessage={id => { setChatOpen(true); setFocusMessage(id); }} />}
          {page === 'budget' && <Budget key={version} {...props} scenario={[scenario, setScenario]} />}
          {page === 'data' && <DataPage key={version} {...props} onReset={reset} />}
          {page === 'settings' && <Settings theme={theme} setTheme={setTheme} actor={actor} setActor={setActor} owners={owners} storeMode={store.current.mode} />}
        </main>
      </div>

      {/* Always mounted: closing the panel or changing page keeps the conversation. */}
      <Copilot key={chatVersion} tables={tables} asOf={asOf} mutate={mutate} open={chatOpen} onClose={() => setChatOpen(false)} onSettings={() => goto('settings')}
        queued={queued} clearQueued={() => setQueued(null)} pageName={selected ? selected.campaign_name : meta.label} pageContext={pageContext} suggestions={suggestions}
        openTask={id => { goto('tasks'); setFocusTask(id); }} focusMessage={focusMessage} clearFocusMessage={() => setFocusMessage(null)} onMessageIds={setMessageIds} />

      {campaignId && <CampaignDrawer key={campaignId} {...props} id={campaignId} onClose={() => setCampaignId(null)} />}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}
