import { useEffect, useMemo, useRef, useState } from 'react';
import { createStore, Store } from './lib/store';
import { Tables, Rec } from './lib/types';
import { applyRecs } from './lib/actions';
import { dashboard, DEFAULT_AS_OF, HISTORY_START } from './lib/analytics';
import { Overview, Diagnose, Decide } from './components/views';
import { Pipeline, Manage } from './components/manage';
import { Plan, DataTab } from './components/plan';
import { Copilot } from './components/Copilot';

const TABS = [
  ['overview', 'Measure'], ['diagnose', 'Diagnose'], ['decide', 'Decide'], ['pipeline', 'Pipeline'], ['manage', 'Campaigns & tasks'], ['plan', '2026 plan'], ['data', 'Data'],
] as const;

export default function App() {
  const store = useRef<Store>(createStore());
  const [tables, setTables] = useState<Tables | null>(null);
  const [error, setError] = useState('');
  const [asOf, setAsOf] = useState(DEFAULT_AS_OF);
  const [tab, setTab] = useState<string>('overview');
  const [chatOpen, setChatOpen] = useState(true);
  const [queued, setQueued] = useState<string | null>(null);
  const [toast, setToast] = useState('');
  const [version, setVersion] = useState(0);
  const tablesRef = useRef<Tables | null>(null);
  tablesRef.current = tables;

  useEffect(() => { store.current.load().then(setTables).catch(e => setError(`Could not load data: ${e.message}`)); }, []);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(''), 2500); return () => clearTimeout(t); }, [toast]);

  const mutate = async (recs: Rec[], removed: string[] = [], msg?: string) => {
    if (!tablesRef.current) return;
    const next = applyRecs(tablesRef.current, recs, removed);
    tablesRef.current = next; setTables(next);
    try {
      if (recs.length) await store.current.upsert(recs);
      if (removed.length) await store.current.remove(removed);
      if (msg) setToast(`${msg} · saved`);
    } catch (e: any) { setError(`Saved on screen but not in storage: ${e.message}`); }
  };
  const reset = async () => { try { const t = await store.current.reset(); setTables(t); setVersion(v => v + 1); setToast('Original data restored'); } catch (e: any) { setError(e.message); } };
  const reload = async () => { try { setTables(await store.current.load()); setVersion(v => v + 1); setToast('Reloaded from storage'); } catch (e: any) { setError(e.message); } };

  const d = useMemo(() => (tables ? dashboard(tables, asOf) : null), [tables, asOf]);
  if (error && !tables) return <div className="page"><div className="error">{error}</div></div>;
  if (!tables || !d) return <div className="page">Loading the sponsorship data…</div>;
  const ask = (q: string) => { setChatOpen(true); setQueued(q); };
  const props = { d, tables, asOf, mutate, ask, goto: setTab };

  return (
    <div className={`app ${chatOpen ? '' : 'chat-closed'}`}>
      <div className="main">
        <div className="topbar">
          <div className="brand"><h1>Sponsorship Growth Center</h1><small>CampusFest · Mumbai · Challenge B · Puneet Yadav</small></div>
          <span className="spacer" />
          <label className="row note" style={{ fontWeight: 600 }}>Snapshot date
            <input type="date" min={HISTORY_START} max={DEFAULT_AS_OF} value={asOf} onChange={e => e.target.value && setAsOf(e.target.value)} /></label>
          <button className="small" onClick={() => setAsOf(DEFAULT_AS_OF)}>Latest</button>
          <span className="pill na" title="Where changes are saved">{store.current.mode === 'supabase' ? 'Saved to Supabase' : 'Saved in this browser'}</span>
          <button className="small" onClick={reload}>Refresh</button>
          {!chatOpen && <button className="small primary" onClick={() => setChatOpen(true)}>Open copilot</button>}
        </div>
        <nav className="tabs" aria-label="Sections">{TABS.map(([k, l]) => <button key={k} className={`tab ${tab === k ? 'active' : ''}`} onClick={() => setTab(k)}>{l}</button>)}</nav>
        {error && <div className="page" style={{ paddingBottom: 0 }}><div className="error">{error} <button className="small" onClick={() => setError('')}>Dismiss</button></div></div>}
        {tab === 'overview' && <Overview {...props} />}
        {tab === 'diagnose' && <Diagnose {...props} />}
        {tab === 'decide' && <Decide {...props} />}
        {tab === 'pipeline' && <Pipeline key={version} {...props} />}
        {tab === 'manage' && <Manage key={version} {...props} />}
        {tab === 'plan' && <Plan {...props} />}
        {tab === 'data' && <DataTab key={version} {...props} onReset={reset} storeMode={store.current.mode} />}
      </div>
      {chatOpen && <Copilot tables={tables} asOf={asOf} mutate={mutate} queued={queued} clearQueued={() => setQueued(null)} onClose={() => setChatOpen(false)} />}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}
