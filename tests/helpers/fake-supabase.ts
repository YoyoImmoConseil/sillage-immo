/* eslint-disable @typescript-eslint/no-explicit-any -- lignes fictives, non typées */
/* Base en mémoire : aucune connexion réseau. Reproduit les filtres PostgREST utilisés par le code audité. */
export type Row = Record<string, any>;
export const createFakeDb = () => {
  const tables: Record<string, Row[]> = {};
  const hooks: Array<(e: { table: string; op: string; phase: "before" | "after" }) => void | Promise<void>> = [];
  let seq = 0;
  const t = (n: string) => (tables[n] ??= []);
  class Q {
    f: Array<(r: Row) => boolean> = []; op = "select"; payload: any; opts: any; o?: [string, boolean]; n?: number; one = 0;
    constructor(public table: string) {}
    select(_c?: string, o?: any) { if (o) this.opts = { ...this.opts, ...o }; return this; }
    insert(p: any) { this.op = "insert"; this.payload = p; return this; }
    upsert(p: any, o?: any) { this.op = "upsert"; this.payload = p; this.opts = o; return this; }
    update(p: any) { this.op = "update"; this.payload = p; return this; }
    delete() { this.op = "delete"; return this; }
    eq(c: string, v: any) { this.f.push((r) => r[c] === v); return this; }
    in(c: string, v: any[]) { this.f.push((r) => v.includes(r[c])); return this; }
    is(c: string, v: any) { this.f.push((r) => (r[c] ?? null) === v); return this; }
    not(c: string, _op: string, v: any) { this.f.push((r) => (r[c] ?? null) !== v); return this; }
    or(e: string) {
      const p = e.split(",").map((x) => x.split(".")) ;
      this.f.push((r) => p.some(([c, op, ...v]) => {
        const val = v.join("."); const cur = r[c] ?? null;
        if (op === "is") return cur === null;
        if (cur === null) return false;
        return op === "gt" ? cur > Number(val) : String(cur) === val;
      })); return this;
    }
    order(c: string, o?: any) { this.o = [c, o?.ascending !== false]; return this; }
    limit(n: number) { this.n = n; return this; }
    single() { this.one = 1; return this; }
    maybeSingle() { this.one = 1; return this; }
    async run() {
      for (const h of hooks) await h({ table: this.table, op: this.op, phase: "before" });
      const rows = t(this.table); let out: Row[] = [];
      const hit = (r: Row) => this.f.every((g) => g(r));
      if (this.op === "select") out = rows.filter(hit);
      if (this.op === "update") { out = rows.filter(hit); out.forEach((r) => Object.assign(r, this.payload)); }
      if (this.op === "delete") { out = rows.filter(hit); tables[this.table] = rows.filter((r) => !hit(r)); }
      if (this.op === "insert" || this.op === "upsert") {
        const keys = this.opts?.onConflict?.split(",") as string[] | undefined;
        for (const p of [this.payload].flat()) {
          const ex = keys && rows.find((r) => keys.every((k) => r[k] === p[k]));
          if (ex) { Object.assign(ex, p); out.push(ex); }
          else { const r = { id: `${this.table}-${++seq}`, ...p }; rows.push(r); out.push(r); }
        }
      }
      if (this.o) { const [c, asc] = this.o; out = [...out].sort((a, b) => (a[c] > b[c] ? 1 : -1) * (asc ? 1 : -1)); }
      if (this.n) out = out.slice(0, this.n);
      const data = out.map((r) => structuredClone(r));
      for (const h of hooks) await h({ table: this.table, op: this.op, phase: "after" });
      return { data: this.one ? (data[0] ?? null) : data, error: null, count: data.length };
    }
    then(a: any, b: any) { return this.run().then(a, b); }
  }
  return { tables, t, hooks, client: { from: (n: string) => new Q(n) }, reset() { for (const k in tables) delete tables[k]; hooks.length = 0; seq = 0; } };
};
