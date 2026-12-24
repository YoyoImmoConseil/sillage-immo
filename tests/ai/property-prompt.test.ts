/* eslint-disable @typescript-eslint/no-explicit-any -- lignes fictives, non typées */
import { beforeEach, describe, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ property: {} as any, writes: [] as any[], calls: [] as any[], fail: 0 }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: { from: (table: string) => {
  const q: any = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: h.property, error: null }),
    insert: async (p: any) => { h.writes.push({ table, p }); return { error: null }; }, update: (p: any) => { h.writes.push({ table, p }); return q; } };
  return q; } } }));
import { suggestCommercialAdvice } from "@/services/fiche-commerciale/advice.service";
import { suggestVitrineHighlights } from "@/services/properties/vitrine.service";

const base = {
  id: "p1", title: "Nice Fabron, 3 pièces avec terrasse", vitrine_quartier: "Fabron", property_type: "apartment", city: "Nice",
  living_area: 72, rooms: 3, bedrooms: 2, bathrooms: 1, floor: 4, has_terrace: true, has_elevator: true, general_condition: "good",
  street: "rue des Lilas Bleus", street_number: "128", formatted_address: "128 rue des Lilas Bleus, 06200 Nice",
  description: "Appartement de 72 m² au 4e étage avec ascenseur. Terrasse plein sud de 12 m² et cuisine équipée. Proche des commerces de Fabron.",
  legal: {}, negotiator: {}, raw_payload: { amenities: ["terrace", "parking"], orientation: "south",
    vendors: [{ first_name: "Zéphirin", last_name: "Valcourt-Test", email: "zephirin.valcourt@exemple.test", phone: "+33 6 00 00 12 34" }] } };
const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const FORBIDDEN = ["zephirin", "valcourt", "lilasbleus", "0600001234", "600001234", "exempletest"];
const leaks = () => { const p = norm(h.calls.map((c) => JSON.stringify(JSON.parse(c.init.body))).join(" ").replace(/\\n/g, " ")); return FORBIDDEN.filter((f) => p.includes(f)); };
const run = async (over: any) => { h.property = { ...base, ...over }; try { return await suggestCommercialAdvice("p1"); } catch (e) { return e as Error; } };
const user = () => JSON.parse(h.calls[0].init.body).messages[1].content as string;

let logs: string[] = [];
beforeEach(() => {
  h.calls.length = 0; h.writes.length = 0; h.fail = 0; logs = [];
  process.env.OPENAI_API_KEY = "cle-factice";
  vi.stubGlobal("fetch", async (url: string, init: any) => {
    h.calls.push({ url, init });
    if (h.fail) return new Response(JSON.stringify({ error: { message: "refus simulé" } }), { status: h.fail });
    return new Response(JSON.stringify({ model: "simulé", choices: [{ finish_reason: "stop", message: { content: '{"advice":"Un trois pièces lumineux.","highlights":["Terrasse"]}' } }] }), { status: 200 });
  });
  for (const k of ["log", "info", "warn", "error"] as const) vi.spyOn(console, k).mockImplementation((...a) => { logs.push(a.map(String).join(" ")); });
});

const LIBRES: Array<[string, string]> = [
  ["forme simple", "Bel appartement de 72 m². Propriétaire : Zéphirin Valcourt-Test, 128 rue des Lilas Bleus, 06 00 00 12 34, zephirin.valcourt@exemple.test."],
  ["majuscules et abréviations", "Bel appartement. M. VALCOURT-TEST Z., 128 R. DES LILAS BLEUS. TEL 0600001234."],
  ["ponctuation et espaces", "Bel appartement. V a l c o u r t - T e s t ; 128, rue  des   Lilas-Bleus ; 06.00.00.12.34 ; zephirin.valcourt [at] exemple.test"],
  ["plusieurs lignes", "Bel appartement.\nContact :\nZéphirin\nValcourt-Test\n128 rue des\nLilas Bleus\n+33 (0)6 00\n00 12 34\nzephirin.valcourt@\nexemple.test"],
  ["sans accent", "Bel appartement. Zephirin Valcourt Test vous recoit au 128 bis, rue des lilas bleus."],
];
describe("Confidentialité de « Suggérer »", () => {
  for (const [nom, texte] of LIBRES) {
    it(`description, ${nom} : rien ne sort`, async () => { await run({ description: texte }); expect(leaks()).toEqual([]); });
    it(`titre, ${nom} : rien ne sort`, async () => { await run({ title: texte }); expect(leaks()).toEqual([]); });
  }
  it("titre absent dans SweepBright : l'adresse complète sert de titre et ne doit pas sortir", async () => {
    await run({ title: base.formatted_address }); expect(leaks()).toEqual([]); });
  it("autres champs libres (quartier, équipements, vue, orientation) : rien ne sort", async () => {
    await run({ vitrine_quartier: "Lilas Bleus, chez Valcourt", general_condition: "voir Zéphirin",
      raw_payload: { ...base.raw_payload, amenities: ["clé chez Valcourt-Test"], view: "sur la rue des Lilas Bleus", orientation: "zephirin.valcourt@exemple.test" } });
    expect(leaks()).toEqual([]); });
  it("propriétaire inconnu de la base mais annoncé (« M. », « Propriétaire : ») : rien ne sort", async () => {
    await run({ raw_payload: { amenities: [] }, street: null, street_number: null, formatted_address: null, description: LIBRES[0][1] + " Mme Valcourt habite 128 av. des Lilas Bleus." });
    expect(leaks()).toEqual([]); });
  it("nom inconnu de la base, sans aucun indice : rien ne sort", async () => {
    await run({ raw_payload: { amenities: [] }, description: "Bel appartement. Zéphirin adore la terrasse." }); expect(leaks()).toEqual([]); });
  it("informations commerciales conservées", async () => {
    await run({}); const u = user();
    for (const x of ["72", "Fabron", "Nice", "Pièces : 3", "Terrasse plein sud de 12 m²", "cuisine équipée", "4e étage"]) expect(u).toContain(x); });
  it("texte mixte : la partie commerciale reste, la partie personnelle part", async () => {
    await run({ description: "Terrasse plein sud de 12 m². Propriétaire : Zéphirin Valcourt-Test. Cuisine équipée." });
    expect(leaks()).toEqual([]); expect(user()).toContain("Terrasse plein sud de 12 m²"); expect(user()).toContain("Cuisine équipée"); });
  it("requête : uniquement les clés attendues, aucune métadonnée, une seule destination", async () => {
    await run({}); expect(h.calls).toHaveLength(1); expect(h.calls[0].url).toBe("https://api.openai.com/v1/chat/completions");
    expect(Object.keys(JSON.parse(h.calls[0].init.body)).sort()).toEqual(["max_tokens", "messages", "model", "response_format", "temperature"]);
    expect(JSON.parse(h.calls[0].init.body).messages).toHaveLength(2); });
  it("aucune écriture en base ni journal, y compris quand le modèle refuse", async () => {
    await run({ description: LIBRES[0][1] }); h.fail = 400; const e = await run({ description: LIBRES[0][1] });
    expect(h.writes).toEqual([]); expect(logs).toEqual([]); expect(FORBIDDEN.filter((f) => norm(String(e)).includes(f))).toEqual([]); });
  it("même contrôle pour « Suggérer » de la fiche vitrine", async () => {
    h.property = { ...base, title: base.formatted_address, description: LIBRES[0][1] }; await suggestVitrineHighlights("p1"); expect(leaks()).toEqual([]); });
});
describe("Tiers et descriptif réaliste", () => {
  it("tiers annoncé par une civilité, autre que le propriétaire connu : rien ne sort", async () => {
    await run({ description: "Belle terrasse. Voir M. Ondin Fictif, 12 av. des Mimosas. Cuisine équipée." });
    expect(JSON.stringify(h.calls.map((c) => c.init.body))).not.toMatch(/Ondin|Mimosas/); });
  // Limite connue : aucun filtre ne reconnaît un prénom isolé et inconnu de la fiche.
  it.fails("limite : tiers inconnu, sans indice, propriétaire connu par ailleurs", async () => {
    await run({ description: "Belle terrasse. Ondin adore la cuisine." });
    expect(JSON.stringify(h.calls.map((c) => c.init.body))).not.toMatch(/Ondin/); });
  it("descriptif réaliste : l'essentiel commercial reste", async () => {
    await run({ title: "NICE FABRON – 3 PIÈCES – TERRASSE", description: "Situé dans une rue calme, ce 3 pièces de 72 m² offre un séjour de 30 m². Vue mer partielle ! Cave et parking. Charges de 1 250 € par an. À 5 minutes du tramway." });
    for (const x of ["NICE FABRON – 3 PIÈCES – TERRASSE", "rue calme", "séjour de 30 m²", "Vue mer partielle", "Cave et parking", "1 250 €", "tramway"]) expect(user()).toContain(x); });
});
