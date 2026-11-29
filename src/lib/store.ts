// Persistence. Supabase (shared, durable) when VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY are set;
// otherwise the browser's localStorage (durable per browser). Every row lives in one `records` table.
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { Rec, Tables, TableName, SOURCE_TABLES, APP_TABLES } from './types';
import { seedTables } from './seed';

export interface Store {
  mode: 'supabase' | 'local';
  load(): Promise<Tables>;
  upsert(recs: Rec[]): Promise<void>;
  remove(pks: string[]): Promise<void>;
  reset(): Promise<Tables>;
}

const ALL: TableName[] = [...SOURCE_TABLES, ...APP_TABLES];
const empty = (): Tables => Object.fromEntries(ALL.map(t => [t, []])) as unknown as Tables;
const group = (recs: Rec[]) => { const t = empty(); for (const r of recs) (t[r.tbl] ||= []).push(r); return t; };
const flatten = (t: Tables) => ALL.flatMap(k => t[k] || []);

// ---------- localStorage ----------
const LS_KEY = 'risa-growth-center:v1';
class LocalStore implements Store {
  mode = 'local' as const;
  private read(): Rec[] | null { try { const s = localStorage.getItem(LS_KEY); return s ? JSON.parse(s) : null; } catch { return null; } }
  private write(recs: Rec[]) {
    try { localStorage.setItem(LS_KEY, JSON.stringify(recs)); }
    catch { throw new Error('This browser refused to save (storage is full or blocked).'); }
  }
  async load() { const r = this.read(); if (r) return group(r); const s = seedTables(); try { this.write(flatten(s)); } catch (e) { console.warn(e); } return s; }
  async upsert(recs: Rec[]) {
    const cur = this.read() || flatten(seedTables());
    const idx = new Map(cur.map((r, i) => [r.pk, i]));
    for (const r of recs) { const i = idx.get(r.pk); if (i === undefined) { idx.set(r.pk, cur.length); cur.push(r); } else cur[i] = r; }
    this.write(cur);
  }
  async remove(pks: string[]) { const s = new Set(pks); this.write((this.read() || []).filter(r => !s.has(r.pk))); }
  async reset() { const s = seedTables(); this.write(flatten(s)); return s; }
}

// ---------- Supabase ----------
class SupaStore implements Store {
  mode = 'supabase' as const;
  constructor(private sb: SupabaseClient) {}
  private async all(): Promise<Rec[]> {
    const out: Rec[] = []; const page = 1000;
    for (let from = 0; ; from += page) {
      const { data, error } = await this.sb.from('records').select('pk,tbl,origin,data').order('pk').range(from, from + page - 1);
      if (error) throw error;
      out.push(...(data as Rec[]));
      if (!data || data.length < page) break;
    }
    return out;
  }
  private async insertAll(recs: Rec[]) {
    for (let i = 0; i < recs.length; i += 500) {
      const { error } = await this.sb.from('records').upsert(recs.slice(i, i + 500).map(r => ({ pk: r.pk, tbl: r.tbl, origin: r.origin, data: r.data })));
      if (error) throw error;
    }
  }
  async load() {
    const recs = await this.all();
    if (recs.length === 0) { const s = seedTables(); await this.insertAll(flatten(s)); return s; }
    return group(recs);
  }
  async upsert(recs: Rec[]) { await this.insertAll(recs); }
  async remove(pks: string[]) { const { error } = await this.sb.from('records').delete().in('pk', pks); if (error) throw error; }
  async reset() {
    // Restore the original rows first, then delete the extras, so a failure part-way never leaves the table empty.
    const s = seedTables(); const seed = flatten(s);
    const keep = new Set(seed.map(r => r.pk));
    await this.insertAll(seed);
    const extra = (await this.all()).map(r => r.pk).filter(pk => !keep.has(pk));
    for (let i = 0; i < extra.length; i += 200) await this.remove(extra.slice(i, i + 200));
    return s;
  }
}

export function createStore(): Store {
  const url = import.meta.env?.VITE_SUPABASE_URL as string | undefined;
  const key = import.meta.env?.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (url && key) return new SupaStore(createClient(url, key, { auth: { persistSession: false } }));
  return new LocalStore();
}
