import { useState } from 'react';
import { Plus } from 'lucide-react';
import { changeStage, createOpportunity, addPayment } from '../lib/actions';
import { cutoffMs } from '../lib/analytics';
import { Stage, OPEN_STAGES, Payment } from '../lib/types';
import { fmtINR, fmtMoney } from '../components/charts';
import { PageProps, Card, Kpi, Button, Callout, DataTable, Drawer, Field, Empty, ErrorNote, Badge, useAction, parseMoney, MONEY_ERROR, STAGES, STAGE_LABEL, SUPPORT_LABEL, fmtDate } from '../components/ui';

const DAY = 86400000;

export function Pipeline(props: PageProps) {
  const { d, tables, asOf } = props;
  const m = d.model;
  const [filter, setFilter] = useState({ status: 'open', campaign: '', q: '' });
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const cut = cutoffMs(asOf);
  // Payments dated after the snapshot stay hidden, the same as on the Overview.
  const payments = tables.payments.map(r => r.data as Payment).filter(p => !(Date.parse(p.received_at) > cut));
  const paidBy: Record<string, number> = {};
  for (const p of payments) paidBy[p.opportunity_id] = (paidBy[p.opportunity_id] || 0) + p.amount_inr;

  const all = [...m.latestOpp.values()];
  const rows = all.filter(o =>
    (filter.status === 'all' || (filter.status === 'open' ? OPEN_STAGES.includes(o.stage) : o.stage === filter.status)) &&
    (!filter.campaign || o.sponsor_campaign_id === filter.campaign) &&
    (!filter.q || o.brand_name.toLowerCase().includes(filter.q.toLowerCase())));

  // Slide 3 dashboard measures: days to sign and advances not recorded within 7 days of signing.
  const signed = all.filter(o => o.stage === 'partner_confirmed').map(o => {
    const at = m.oppHist.get(o.opportunity_id)!.find(h => h.stage === 'partner_confirmed')!.effective_at;
    return { o, at };
  });
  const lateAdvance = signed.filter(({ o, at }) => cut - Date.parse(at) > 7 * DAY && !payments.some(p => p.opportunity_id === o.opportunity_id && p.kind !== 'balance'));

  return (
    <div className="page">
      <div className="grid kpis three-up">
        <Kpi label="Median days to sign" value={d.totals.median_days_to_confirm ?? '—'} tip="Median days from a deal's first record to its first Confirmed record. The deck's cash-first rule watches this: over 12 days is a warning." />
        <Kpi label="Advance not recorded" value={lateAdvance.length} tip="Confirmed deals signed more than 7 days ago with no advance or full payment recorded in this tool."
          meta={lateAdvance.length ? `${fmtMoney(lateAdvance.reduce((s, x) => s + (x.o.confirmed_value_inr || 0), 0))} of confirmed value. The source data has no receipts, so this means "not recorded".` : 'Every older signing has a payment recorded.'} />
        <Kpi label="Cash recorded" value={fmtMoney(d.cash.payments_recorded_inr)} tip="Sum of recorded payments up to the snapshot date." meta={`${d.cash.payments_count} payments`} />
      </div>
      <Callout>Changes take effect on the snapshot date (<b>{fmtDate(asOf)}</b>, 18:00 IST) and are added as a new history version. Original records are never overwritten, and every page and the copilot update at once.</Callout>
      <Card title={`Deals (${rows.length})`} sub="Select a deal to change its stage or record a payment."
        actions={<Button className="primary" onClick={() => setAdding(true)}><Plus size={16} />Add deal</Button>}>
        <div className="filters">
          <input type="search" placeholder="Search brand" aria-label="Search brand" value={filter.q} onChange={e => setFilter({ ...filter, q: e.target.value })} />
          <select aria-label="Stage filter" value={filter.status} onChange={e => setFilter({ ...filter, status: e.target.value })}><option value="open">Open stages</option><option value="all">All stages</option>{STAGES.map(s => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}</select>
          <select aria-label="Campaign filter" value={filter.campaign} onChange={e => setFilter({ ...filter, campaign: e.target.value })}><option value="">All campaigns</option>{[...m.campaignsById.values()].map(c => <option key={c.sponsor_campaign_id} value={c.sponsor_campaign_id}>{c.campaign_name}</option>)}</select>
        </div>
        <DataTable rows={rows} rowKey={o => o.opportunity_id} pageSize={15} initialSort={{ key: 'last', dir: -1 }} onRowClick={o => setOpenId(o.opportunity_id)}
          empty={<Empty action={<Button className="small" onClick={() => setFilter({ status: 'all', campaign: '', q: '' })}>Clear filters</Button>}>No deal matches these filters.</Empty>}
          columns={[
            { key: 'brand', label: 'Brand', sort: o => o.brand_name, render: o => <><b>{o.brand_name}</b><div className="note">{o.opportunity_id} · {o.industry}</div></> },
            { key: 'campaign', label: 'Campaign', sort: o => m.campaignsById.get(o.sponsor_campaign_id)?.campaign_name, render: o => m.campaignsById.get(o.sponsor_campaign_id)?.campaign_name },
            { key: 'type', label: 'Support', sort: o => o.support_type, render: o => SUPPORT_LABEL[o.support_type] || o.support_type },
            { key: 'stage', label: 'Stage', sort: o => STAGES.indexOf(o.stage), render: o => <Badge tone={o.stage === 'partner_confirmed' ? 'good' : o.stage === 'lost' || o.stage === 'withdrawn' ? 'bad' : 'idle'}>{STAGE_LABEL[o.stage as Stage]}</Badge> },
            { key: 'prop', label: 'Proposed', num: true, sort: o => o.proposed_value_inr, render: o => fmtMoney(o.proposed_value_inr) },
            { key: 'conf', label: 'Confirmed', num: true, sort: o => o.confirmed_value_inr, render: o => fmtMoney(o.confirmed_value_inr) },
            { key: 'cash', label: 'Cash recorded', num: true, sort: o => paidBy[o.opportunity_id] || 0, render: o => fmtMoney(paidBy[o.opportunity_id] || 0) },
            { key: 'last', label: 'Last change', sort: o => Date.parse(o.last_change_at), render: o => fmtDate(o.last_change_at) },
            { key: 'owner', label: 'Owner', sort: o => o.owner_name, render: o => o.owner_name },
            { key: 'act', label: '', render: o => <Button className="small" onClick={() => setOpenId(o.opportunity_id)}>Manage</Button> },
          ]} />
      </Card>
      {openId && m.latestOpp.get(openId) && <DealDrawer key={openId} {...props} id={openId} payments={payments.filter(p => p.opportunity_id === openId)} onClose={() => setOpenId(null)} />}
      {adding && <NewDealDrawer {...props} onClose={() => setAdding(false)} />}
    </div>
  );
}

function DealDrawer({ d, tables, asOf, mutate, id, payments, onClose }: PageProps & { id: string; payments: Payment[]; onClose: () => void }) {
  const o = d.model.latestOpp.get(id)!;
  const history = d.model.oppHist.get(id)!;
  const valueFor = (stage: Stage) => String((stage === 'partner_confirmed' ? o.confirmed_value_inr || o.proposed_value_inr : o.proposed_value_inr) || 0);
  const [stage, setStage] = useState<Stage>(o.stage);
  const [value, setValue] = useState(valueFor(o.stage));
  const paid = payments.reduce((s, p) => s + p.amount_inr, 0);
  const due = Math.max(0, (o.confirmed_value_inr || 0) - paid);
  const [pay, setPay] = useState({ amount: '', kind: 'advance' as Payment['kind'] });
  const stageAct = useAction(), payAct = useAction();
  const confirming = stage === 'partner_confirmed';
  const dirty = stage !== o.stage || value !== valueFor(stage);

  const saveStage = () => stageAct.run(async () => {
    const v = parseMoney(value);
    if (v === null) throw new Error(MONEY_ERROR);
    // Confirming keeps the proposed value and records the confirmed one; other stages edit the proposed value.
    await mutate(changeStage(tables, asOf, id, stage, confirming ? { confirmed_value_inr: v } : { proposed_value_inr: v }), [], 'Stage updated');
  });
  const savePayment = () => payAct.run(async () => {
    const v = parseMoney(pay.amount);
    if (v === null || v <= 0) throw new Error('Enter an amount above 0, for example 40,000.');
    await mutate(addPayment(tables, asOf, { opportunity_id: id, amount_inr: v, kind: pay.kind }), [], 'Payment recorded');
    setPay({ amount: '', kind: 'balance' });
  });

  return (
    <Drawer title={o.brand_name} sub={`${o.opportunity_id} · ${d.model.campaignsById.get(o.sponsor_campaign_id)?.campaign_name} · ${o.owner_name}`} onClose={onClose}>
      <h3>Change stage</h3>
      <div className="form">
        <Field label="Stage"><select value={stage} onChange={e => { const s = e.target.value as Stage; setStage(s); setValue(valueFor(s)); }}>{STAGES.map(s => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}</select></Field>
        <Field label={confirming ? 'Confirmed value (₹)' : 'Proposed value (₹)'}><input inputMode="numeric" value={value} onChange={e => setValue(e.target.value)} /></Field>
      </div>
      <ErrorNote>{stageAct.error}</ErrorNote>
      <div className="row"><Button className="primary" busy={stageAct.busy} disabled={!dirty} title={dirty ? undefined : 'Change the stage or value first'} onClick={saveStage}>Save stage</Button>
        <Button disabled={!dirty} onClick={() => { setStage(o.stage); setValue(valueFor(o.stage)); stageAct.setError(''); }}>Cancel</Button></div>

      <h3>Payments</h3>
      {payments.length ? <ul className="list">{payments.map(p => <li key={p.payment_id}><span className="grow">{fmtINR(p.amount_inr)}<small>{p.kind} · {fmtDate(p.received_at)}</small></span></li>)}</ul> : <p className="note">No payment recorded for this deal.</p>}
      {o.stage !== 'partner_confirmed' ? <p className="note">Payments can be recorded once the deal is Confirmed.</p> : due === 0 && o.confirmed_value_inr > 0 ? <p className="note">The confirmed value is fully paid.</p> : <>
        <div className="form">
          <Field label={`Amount (₹), ${fmtINR(due)} unpaid`}><input inputMode="numeric" placeholder={String(Math.round(due / 2))} value={pay.amount} onChange={e => setPay({ ...pay, amount: e.target.value })} /></Field>
          <Field label="Type"><select value={pay.kind} onChange={e => setPay({ ...pay, kind: e.target.value as Payment['kind'] })}><option value="advance">Advance</option><option value="balance">Balance</option><option value="full">Full</option></select></Field>
        </div>
        <ErrorNote>{payAct.error}</ErrorNote>
        <div className="row"><Button className="primary" busy={payAct.busy} disabled={!pay.amount.trim()} title={pay.amount.trim() ? undefined : 'Enter an amount first'} onClick={savePayment}>Record payment</Button>
          <Button disabled={!pay.amount} onClick={() => { setPay({ amount: '', kind: 'advance' }); payAct.setError(''); }}>Cancel</Button></div>
      </>}

      <h3>Stage history</h3>
      <ul className="list">{[...history].reverse().map(h => <li key={h.history_id}><span className="grow">{STAGE_LABEL[h.stage as Stage]}<small>{fmtDate(h.effective_at)}</small></span><span>{fmtMoney(h.stage === 'partner_confirmed' ? h.confirmed_value_inr : h.proposed_value_inr)}</span></li>)}</ul>
    </Drawer>
  );
}

function NewDealDrawer({ d, tables, asOf, mutate, onClose }: PageProps & { onClose: () => void }) {
  const m = d.model;
  const [f, setF] = useState({ brand_id: '', campaign: '', value: '75,000', support: 'cash' as 'cash' | 'in_kind' });
  const act = useAction();
  const ready = !!f.brand_id && !!f.campaign;
  const save = () => act.run(async () => {
    const v = parseMoney(f.value);
    if (v === null) throw new Error(MONEY_ERROR);
    await mutate(createOpportunity(tables, asOf, { brand_id: f.brand_id, sponsor_campaign_id: f.campaign, support_type: f.support, proposed_value_inr: v }), [], 'Deal created');
    onClose();
  });
  return (
    <Drawer title="Add deal" sub="Starts at Prospecting on the snapshot date." onClose={onClose}
      footer={<><Button onClick={onClose}>Cancel</Button><Button className="primary" busy={act.busy} disabled={!ready} title={ready ? undefined : 'Choose a brand and a campaign'} onClick={save}>Add deal</Button></>}>
      <div className="form one">
        <Field label="Brand" required><select value={f.brand_id} onChange={e => setF({ ...f, brand_id: e.target.value })}><option value="">Choose a brand</option>{[...m.rows.brands].sort((a, b) => a.brand_name.localeCompare(b.brand_name)).map(b => <option key={b.brand_id} value={b.brand_id}>{b.brand_name} ({b.brand_id})</option>)}</select></Field>
        <Field label="Campaign" required><select value={f.campaign} onChange={e => setF({ ...f, campaign: e.target.value })}><option value="">Choose a campaign</option>{[...m.campaignsById.values()].map(c => <option key={c.sponsor_campaign_id} value={c.sponsor_campaign_id}>{c.campaign_name}</option>)}</select></Field>
        <Field label="Support type"><select value={f.support} onChange={e => setF({ ...f, support: e.target.value as 'cash' | 'in_kind' })}><option value="cash">Cash</option><option value="in_kind">In-kind</option></select></Field>
        <Field label="Proposed value (₹)"><input inputMode="numeric" value={f.value} onChange={e => setF({ ...f, value: e.target.value })} /></Field>
      </div>
      <ErrorNote>{act.error}</ErrorNote>
    </Drawer>
  );
}
