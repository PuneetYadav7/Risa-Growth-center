// Shared types for the RISA Sponsorship Growth Center.
export type Row = Record<string, any>;

export interface Rec<T extends Row = Row> {
  pk: string;            // storage key (unique per stored row, even for duplicate source rows)
  tbl: TableName;
  origin: 'seed' | 'user' | 'ai';
  data: T;
}

export type SourceTable =
  | 'event' | 'targets' | 'brands' | 'contacts' | 'campaigns' | 'interactions'
  | 'qualification' | 'opportunities' | 'opportunity_history' | 'activations';
export type AppTable = 'tasks' | 'payments' | 'campaign_meta' | 'settings' | 'activity';
export type TableName = SourceTable | AppTable;

export const SOURCE_TABLES: SourceTable[] = [
  'event', 'targets', 'brands', 'contacts', 'campaigns', 'interactions',
  'qualification', 'opportunities', 'opportunity_history', 'activations',
];
export const APP_TABLES: AppTable[] = ['tasks', 'payments', 'campaign_meta', 'settings', 'activity'];

export type Tables = Record<TableName, Rec[]>;

export type Stage = 'prospecting' | 'contacted' | 'proposal_sent' | 'negotiating' | 'partner_confirmed' | 'lost' | 'withdrawn';
export const OPEN_STAGES: Stage[] = ['prospecting', 'contacted', 'proposal_sent', 'negotiating'];
export const CLOSED_STAGES: Stage[] = ['partner_confirmed', 'lost', 'withdrawn'];
export const STAGE_ORDER: Stage[] = ['prospecting', 'contacted', 'proposal_sent', 'negotiating', 'partner_confirmed'];

export interface Task {
  task_id: string;
  title: string;
  description?: string;
  campaign_id?: string | null;
  owner_name?: string | null;
  due_date?: string | null;       // YYYY-MM-DD
  status: 'todo' | 'in_progress' | 'blocked' | 'done';
  priority: 'high' | 'medium' | 'low';
  source: 'manual' | 'ai' | 'simulated';
  created_at: string;
  reason?: string;
  chat_ref?: string;              // id of the copilot message that drafted this task
}

export interface Payment {
  payment_id: string;
  opportunity_id: string;
  amount_inr: number;
  received_at: string;           // ISO with +05:30
  kind: 'advance' | 'balance' | 'full';
  note?: string;
}

export interface CampaignMeta {
  sponsor_campaign_id: string;
  status: 'active' | 'paused' | 'stopped' | 'planned';
  budget_inr: number;
  spend_inr: number;
  notes?: string;
  simulated: boolean;            // true = budget or spend is still a simulated assumption, not source data
  budget_simulated?: boolean;
  spend_simulated?: boolean;
  // Execution fields the team can change. They sit here so the source campaign rows stay untouched.
  owner_id?: string;
  owner_name?: string;
  end_date?: string;             // YYYY-MM-DD campaign deadline
  bet_id?: string;               // which 2026 bet this campaign executes
}

export interface Activity {
  activity_id: string;
  at: string;
  who: string;
  campaign_id?: string | null;
  area: string;
  label: string;
  changes: { field: string; from: unknown; to: unknown }[];
}

export interface Settings {
  key: 'assumptions';
  collection_rate: number;       // share of confirmed cash collected before the fest
  in_kind_counts_as_cash: boolean;
}
