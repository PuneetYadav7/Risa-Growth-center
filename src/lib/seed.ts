// Builds the original dataset state (plus clearly-labelled simulated app data).
import raw from '../data/sponsor_dataset.json';
import { Rec, Tables, SOURCE_TABLES, APP_TABLES, CampaignMeta, Task, Settings } from './types';

// Simulated campaign budgets: the sponsor dataset has no spend data, so these are assumptions (₹1L total plan).
export const SIMULATED_META: CampaignMeta[] = [
  { sponsor_campaign_id: 'SC01', status: 'active', budget_inr: 15000, spend_inr: 14000, simulated: true, notes: 'Email tool + list research (simulated).' },
  { sponsor_campaign_id: 'SC02', status: 'active', budget_inr: 10000, spend_inr: 8000, simulated: true, notes: 'Alumni coffee meetings (simulated).' },
  { sponsor_campaign_id: 'SC03', status: 'active', budget_inr: 20000, spend_inr: 18000, simulated: true, notes: 'LinkedIn Sales Navigator seat (simulated).' },
  { sponsor_campaign_id: 'SC04', status: 'active', budget_inr: 12000, spend_inr: 9000, simulated: true, notes: 'Partner page + promotion (simulated).' },
  { sponsor_campaign_id: 'SC05', status: 'active', budget_inr: 18000, spend_inr: 16000, simulated: true, notes: 'Creator finder fees (simulated).' },
  { sponsor_campaign_id: 'SC06', status: 'active', budget_inr: 5000, spend_inr: 4000, simulated: true, notes: 'Re-engagement emails (simulated).' },
];

export const SIMULATED_TASKS: Task[] = [
  { task_id: 'TK001', title: 'Send results report to Beardo before renewal call', campaign_id: 'SC05', owner_name: 'Nisha Rao', due_date: '2025-04-18', status: 'todo', priority: 'high', source: 'simulated', created_at: '2025-04-14T10:00:00+05:30' },
  { task_id: 'TK002', title: 'Review stalled LinkedIn negotiations with Riya', campaign_id: 'SC03', owner_name: 'Riya Kapoor', due_date: '2025-04-08', status: 'in_progress', priority: 'medium', source: 'simulated', created_at: '2025-04-01T10:00:00+05:30' },
  { task_id: 'TK003', title: 'Clean bounced contacts from discovery email list', campaign_id: 'SC01', owner_name: 'Kabir Shah', due_date: '2025-03-28', status: 'done', priority: 'low', source: 'simulated', created_at: '2025-03-20T10:00:00+05:30' },
];

export const DEFAULT_SETTINGS: Settings = { key: 'assumptions', collection_rate: 0.8, in_kind_counts_as_cash: false };

export function seedTables(): Tables {
  const t = {} as Tables;
  for (const tbl of SOURCE_TABLES) {
    const rows = (raw as any)[tbl] as any[];
    t[tbl] = rows.map((data, i): Rec => ({ pk: `${tbl}:${i}`, tbl, origin: 'seed', data }));
  }
  for (const tbl of APP_TABLES) t[tbl] = [];
  t.campaign_meta = SIMULATED_META.map((d, i) => ({ pk: `campaign_meta:${d.sponsor_campaign_id}`, tbl: 'campaign_meta', origin: 'seed', data: d }));
  t.tasks = SIMULATED_TASKS.map(d => ({ pk: `tasks:${d.task_id}`, tbl: 'tasks', origin: 'seed', data: d }));
  t.settings = [{ pk: 'settings:assumptions', tbl: 'settings', origin: 'seed', data: DEFAULT_SETTINGS }];
  return t;
}

export const FIELD_GUIDE = (raw as any).field_guide as { source_table: string; field: string; data_type: string; meaning: string }[];
export const READ_ME = (raw as any).read_me as { topic: string; description: string }[];
