/* eslint-disable @typescript-eslint/no-explicit-any -- lignes fictives, non typées */
import { beforeEach, describe, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ db: null as any, estate: null as any, mails: [] as any[], onSend: null as any }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env/server", () => ({ serverEnv: { PUBLIC_SITE_URL: "https://exemple.test" } }));
vi.mock("@/lib/cache/revalidate", () => ({ revalidatePublicListings: vi.fn() }));
vi.mock("@/lib/supabase/admin", async () => {
  const { createFakeDb } = await import("../helpers/fake-supabase");
  h.db = createFakeDb();
  return { supabaseAdmin: h.db.client };
});
vi.mock("@/services/properties/sweepbright-client.service", () => ({
  sweepBrightClient: { getEstate: async () => structuredClone(h.estate), setEstateUrl: async () => undefined } }));
vi.mock("@/services/properties/sweepbright-media-cache.service", () => ({ cacheSweepBrightMedia: vi.fn() }));
vi.mock("@/services/contacts/contact-identity.service", () => ({ ensureContactIdentity: vi.fn() }));
vi.mock("@/services/reconciliation/reconcile.service", () => ({ reconcileSweepBrightProperty: vi.fn() }));
// Seule la journalisation est neutralisée ; la lecture de l'ancien prix reste le vrai code.
vi.mock("@/services/properties/sweepbright-history.service", async (orig) => ({
  ...(await orig<any>()), recordSweepBrightHistory: async () => ({ statusRecorded: false }), recordSweepBrightDeletionHistory: vi.fn() }));
// Dernier point avant l'extérieur : le vrai rendu des mails est conservé, l'envoi est simulé.
vi.mock("@/lib/email/smtp", () => ({
  sendTransactionalEmail: async (m: any) => { h.mails.push(m); await h.onSend?.(m); return { sent: true, provider: "simulé" }; } }));

import { processSweepBrightDelivery } from "@/services/properties/sweepbright-sync.service";
import { runScheduledBuyerAlerts } from "@/services/buyers/buyer-alert-schedule.service";
import { processBuyerAlerts } from "@/services/buyers/buyer-alert.service";
import { recomputeMatchesForProperty } from "@/services/buyers/buyer-matching.service";

const VENDOR = { vendor_percentage: 5 }, BUYER = { buyer_percentage: 5 };
const estate = (id: string, price: number, extra: any = {}) => ({
  id, type: "apartment", status: "available", negotiation: "sale", description_title: { fr: `Bien fictif ${id}` },
  location: { city: "Nice", postal_code: "06000" }, price: { amount: price, currency: "EUR" }, bedrooms: 2, living_rooms: 1,
  sizes: { liveable_area: { size: 70 } }, images: [], ...VENDOR, ...extra });
const property = (id: string, over: any = {}, raw: any = VENDOR) => {
  h.db.t("properties").push({ id: `p-${id}`, source: "sweepbright", source_ref: id, availability_status: "available", negotiation: "sale",
    raw_payload: { negotiation: "sale", ...raw }, postal_code: "06000" });
  h.db.t("property_listings").push({ id: `l-${id}`, property_id: `p-${id}`, business_type: "sale", is_published: true, publication_status: "active",
    title: `Bien fictif ${id}`, city: "Nice", property_type: "apartment", price_amount: 300000, rooms: 3, bedrooms: 2, living_area: 70,
    canonical_path: `/06000/${id}`, ...over });
};
const buyer = (n = 1) => {
  h.db.t("buyer_leads").push({ id: `lead-${n}`, email: `acquereur${n}@exemple.test`, full_name: "Acquéreur Fictif", source: "website_form", email_verified_at: null });
  h.db.t("client_projects").push({ id: `proj-${n}`, title: "Recherche fictive" });
  h.db.t("buyer_search_profiles").push({ id: `prof-${n}`, buyer_lead_id: `lead-${n}`, client_project_id: `proj-${n}`, status: "active", business_type: "sale",
    property_types: [], cities: ["Nice"], budget_max: 350000 });
};
const match = (id: string, notified: number | null, n = 1) => h.db.t("buyer_property_matches").push({ id: `m-${id}-${n}`, buyer_lead_id: `lead-${n}`,
  buyer_search_profile_id: `prof-${n}`, property_id: `p-${id}`, property_listing_id: `l-${id}`, score: 65,
  notified_at: notified ? "2026-12-01T09:00:00Z" : null, notified_price_amount: notified });
const deliver = async (e: any, id = "d1") => {
  h.estate = e;
  h.db.t("crm_webhook_deliveries").push({ id, provider: "sweepbright", status: "received", attempts: 0, created_at: new Date().toISOString(),
    payload: { estate_id: e.id, event: "estate-updated" } });
  return processSweepBrightDelivery(id);
};
const about = (id: string) => h.mails.filter((m) => `${m.subject}${m.text}${m.html}`.includes(`/06000/${id}`));
const listing = (id: string) => h.db.t("property_listings").find((r: any) => r.id === `l-${id}`);

beforeEach(() => { h.db.reset(); h.mails.length = 0; h.onSend = null; });

describe("Alertes acquéreurs", () => {
  it("dépublication (honoraires acquéreur) + baisse simultanées : aucun mail", async () => {
    property("A"); buyer(); match("A", 300000);
    await deliver(estate("A", 280000, { vendor_percentage: 0, ...BUYER }));
    expect(about("A").map((m) => m.subject)).toEqual([]);
    expect(listing("A").is_published).toBe(false);
  });
  it("bien retiré (withdrawn) + baisse : aucun mail", async () => {
    property("A"); buyer(); match("A", 300000);
    await deliver(estate("A", 280000, { status: "withdrawn" }));
    expect(listing("A").is_published).toBe(false);
    expect(about("A").map((m) => m.subject)).toEqual([]);
  });
  it("bien vendu, prix final plus bas : aucun mail", async () => {
    property("A"); buyer(); match("A", 300000);
    await deliver(estate("A", 290000, { status: "sold" }));
    expect(listing("A").is_published).toBe(false);
    expect(about("A").map((m) => m.subject)).toEqual([]);
  });
  it("dépublication sans baisse : aucun mail", async () => {
    property("A"); buyer(); match("A", 300000);
    await deliver(estate("A", 300000, { vendor_percentage: 0, ...BUYER }));
    await runScheduledBuyerAlerts();
    expect(h.mails).toEqual([]);
  });
  it("correspondance en attente, dépubliée avant le créneau : aucun mail", async () => {
    property("A"); buyer(); match("A", null);
    await deliver(estate("A", 280000, { vendor_percentage: 0, ...BUYER }));
    await runScheduledBuyerAlerts();
    expect(h.mails).toEqual([]);
  });
  it("candidat déjà retenu puis dépublié avant l'envoi : aucun mail", async () => {
    property("A"); buyer();
    const { alertCandidates } = await recomputeMatchesForProperty("p-A");
    Object.assign(listing("A"), { is_published: false, publication_status: "inactive" });
    await processBuyerAlerts(alertCandidates);
    expect(h.mails).toEqual([]);
  });
  it("dépublication pendant le lot, après le 1er mail : le 2e acquéreur ne reçoit rien", async () => {
    property("A"); buyer(1); buyer(2);
    h.onSend = () => Object.assign(listing("A"), { is_published: false, publication_status: "inactive" });
    await runScheduledBuyerAlerts();
    expect(h.mails).toHaveLength(1);
  });
  it("même chose pour « Nouveau prix »", async () => {
    property("A"); buyer(1); buyer(2); match("A", 300000, 1); match("A", 300000, 2);
    h.onSend = () => Object.assign(listing("A"), { is_published: false, publication_status: "inactive" });
    await deliver(estate("A", 280000));
    expect(h.mails).toHaveLength(1);
  });
  it("groupe mixte, dépublié entre sélection et envoi : seul le bien publié figure", async () => {
    property("A"); property("B"); buyer();
    const c = [...(await recomputeMatchesForProperty("p-A")).alertCandidates, ...(await recomputeMatchesForProperty("p-B")).alertCandidates];
    Object.assign(listing("B"), { is_published: false, publication_status: "inactive" });
    await processBuyerAlerts(c);
    expect(about("A")).toHaveLength(1);
    expect(about("B")).toHaveLength(0);
    expect(h.db.t("buyer_property_matches").find((m: any) => m.property_id === "p-B").notified_at ?? null).toBeNull();
  });
  it("groupe mixte, dépublié avant le créneau : seul le bien publié figure", async () => {
    property("A"); property("B", { is_published: false, publication_status: "inactive" }); buyer(); match("B", null);
    await runScheduledBuyerAlerts();
    expect(about("A")).toHaveLength(1); expect(about("B")).toHaveLength(0);
  });
  it("annonce charge acquéreur encore publiée (pas resynchronisée) : aucun mail", async () => {
    property("A", {}, BUYER); buyer();
    await runScheduledBuyerAlerts();
    expect(h.mails).toEqual([]);
  });
  it("baisse normale, honoraires vendeur : un seul « Nouveau prix », pas de doublon au rejeu ni au créneau", async () => {
    property("A"); buyer(); match("A", 300000);
    await deliver(estate("A", 280000), "d1");
    await deliver(estate("A", 280000), "d2");
    await runScheduledBuyerAlerts();
    expect(h.mails.map((m) => m.subject)).toEqual(["Nouveau prix : Bien fictif A"]);
  });
  it("nouveau bien publié : une seule alerte groupée", async () => {
    property("A"); property("B"); buyer();
    await runScheduledBuyerAlerts(); await runScheduledBuyerAlerts();
    expect(h.mails).toHaveLength(1);
    expect(about("A")).toHaveLength(1); expect(about("B")).toHaveLength(1);
  });
  it("location, honoraires locataire : la baisse de loyer est toujours signalée", async () => {
    property("A", { business_type: "rental", price_amount: 1000 }); buyer(); match("A", 1000);
    Object.assign(h.db.t("buyer_search_profiles")[0], { business_type: "rental", budget_max: 1200 });
    await deliver(estate("A", 900, { negotiation: "let", ...BUYER, price_base_rent: { amount: 900 } }));
    expect(h.mails).toHaveLength(1);
  });
  it("deux traitements simultanés de la même baisse : un seul mail", async () => {
    property("A", { price_amount: 280000 }); buyer(); match("A", 300000);
    const { processPriceDropAlerts } = await import("@/services/buyers/buyer-alert.service");
    const input = { propertyListingId: "l-A", previousPrice: 300000, currentPrice: 280000 };
    await Promise.all([processPriceDropAlerts(input), processPriceDropAlerts(input)]);
    expect(h.mails).toHaveLength(1);
  });
  it("deux passages simultanés de l'alerte groupée : un seul mail", async () => {
    property("A"); buyer();
    const { alertCandidates } = await recomputeMatchesForProperty("p-A");
    await Promise.all([processBuyerAlerts(alertCandidates), processBuyerAlerts(alertCandidates)]);
    expect(h.mails).toHaveLength(1);
  });
});
describe("Reprise après échec", () => {
  it("envoi en échec : l'alerte reste à envoyer au créneau suivant", async () => {
    property("A"); buyer(); h.onSend = () => { throw new Error("panne simulée"); };
    vi.spyOn(console, "error").mockImplementation(() => {});
    await runScheduledBuyerAlerts(); h.onSend = null; h.mails.length = 0;
    await runScheduledBuyerAlerts(); expect(h.mails).toHaveLength(1); });
});
