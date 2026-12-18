import { inflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  POLIRIS_FIELD_COUNT,
  formatPolirisDate,
  sanitizePolirisText,
  serializePolirisLine,
} from "@/lib/portals/poliris/format";
import { buildPolirisListing, buildPolirisReference } from "@/lib/portals/poliris/mapper";
import { buildZip, crc32 } from "@/lib/portals/zip";
import type { Database } from "@/types/db/supabase";

type ListingRow = Database["public"]["Tables"]["property_listings"]["Row"];
type PropertyRow = Database["public"]["Tables"]["properties"]["Row"];
type MediaRow = Database["public"]["Tables"]["property_media"]["Row"];

const STAMP = "2026-01-01T00:00:00.000Z";
const context = { agencyId: "140081", siteUrl: "https://www.sillage-immo.com", feeScaleUrl: null };

const splitLine = (line: string) => {
  expect(line.startsWith('"')).toBe(true);
  expect(line.endsWith('"!#')).toBe(true);
  return line.slice(1, -3).split('"!#"');
};

const makeProperty = (overrides: Partial<PropertyRow> = {}): PropertyRow =>
  ({
    id: "11111111-2222-3333-4444-555555555555",
    created_at: STAMP,
    updated_at: STAMP,
    last_synced_at: STAMP,
    source: "sweepbright",
    source_ref: "estate-1",
    company_id: null,
    project_id: null,
    is_project: false,
    kind: "sale",
    negotiation: "sale",
    title: "NICE – EGLISE RUSSE 2 PIÈCES AVEC BALCON – 4e ÉTAGE – ASCENSEUR – CAVE",
    description:
      "Au 4e étage avec ascenseur d'une résidence soignée, deux pièces lumineux avec balcon.\nCave en sous-sol. Proche \"Église Russe\" | tramway.",
    property_type: "apartment",
    sub_type: null,
    availability_status: "available",
    general_condition: null,
    street: "Avenue Gay",
    street_number: "19",
    postal_code: "06000",
    city: "Nice",
    country: "FR",
    formatted_address: null,
    latitude: 43.7034,
    longitude: 7.2552,
    living_area: 32.18,
    plot_area: null,
    bedrooms: 1,
    bathrooms: 0,
    rooms: 2,
    floor: 4,
    has_terrace: false,
    has_elevator: true,
    virtual_tour_url: null,
    video_url: "https://www.youtube.com/watch?v=abc",
    appointment_service_url: null,
    negotiator: { first_name: "Jordan", last_name: "Saiman", phone: "+33 6 12 34 56 78" },
    legal: {
      energy: {
        dpe: "D",
        dpe_date: "2026-07-22",
        epc_value: 168,
        co2_emissions: 33,
        greenhouse_emissions: "D",
        estimated_energy_costs: { year: 2023, maximum: { amount: 880 }, minimum: { amount: 610 } },
      },
      regulations: { ongoing_litigation: false },
    },
    raw_payload: {
      price: { amount: 195000, currency: "EUR" },
      vendor_percentage: 6,
      mandate: { number: "177" },
      amenities: ["basement", "balcony", "lift"],
      shower_rooms: 1,
      living_rooms: 1,
      bedrooms: 1,
      building: { construction: { year: 1965, residential_lots: 40 }, number_of_floor_building: 5 },
      price_yearly_budgeted_building_costs: { amount: 1735, currency: "EUR" },
    },
    metadata: {},
    vitrine_highlights: [],
    vitrine_quartier: null,
    vitrine_updated_at: null,
    vitrine_updated_by: null,
    vitrine_main_media_ref: null,
    vitrine_card_media_ref: null,
    ...overrides,
  }) as PropertyRow;

const makeListing = (overrides: Partial<ListingRow> = {}): ListingRow =>
  ({
    id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
    property_id: "11111111-2222-3333-4444-555555555555",
    business_type: "sale",
    price_amount: 195000,
    price_currency: "EUR",
    is_published: true,
    publication_status: "active",
    title: null,
    city: "Nice",
    postal_code: "06000",
    property_type: "apartment",
    living_area: 32.18,
    listing_metadata: {},
    ...overrides,
  }) as ListingRow;

const makeMedia = (ordinal: number, overrides: Partial<MediaRow> = {}): MediaRow =>
  ({
    id: `m${ordinal}`,
    property_id: "11111111-2222-3333-4444-555555555555",
    remote_media_id: `r${ordinal}`,
    kind: "image",
    ordinal,
    title: null,
    description: null,
    content_type: "image/jpeg",
    remote_url: null,
    cached_url: `https://cdn.example.com/p/${ordinal}.jpg`,
    expires_at: null,
    metadata: {},
    created_at: STAMP,
    updated_at: STAMP,
    ...overrides,
  }) as MediaRow;

describe("syntaxe Poliris", () => {
  it("écrit 334 champs entre guillemets séparés par !#, avec le !# final", () => {
    const cells = splitLine(serializePolirisLine({ 1: "140081", 3: "vente", 334: 185 }));
    expect(cells).toHaveLength(POLIRIS_FIELD_COUNT);
    expect(cells[0]).toBe("140081");
    expect(cells[2]).toBe("vente");
    expect(cells[333]).toBe("185");
  });

  it("formate booléens, décimaux et dates", () => {
    const cells = splitLine(serializePolirisLine({ 13: true, 26: false, 16: 32.184, 22: formatPolirisDate("2026-07-02") }));
    expect(cells[12]).toBe("OUI");
    expect(cells[25]).toBe("NON");
    expect(cells[15]).toBe("32.18");
    expect(cells[21]).toBe("02/07/2026");
  });

  it("neutralise guillemets, | et sauts de ligne dans les textes", () => {
    expect(sanitizePolirisText('Proche "mer" | plage\n\n\n<b>calme</b>')).toBe("Proche 'mer' / plage<br><br>calme");
  });
});

describe("archive zip", () => {
  it("contient Annonces.csv lisible", () => {
    const zip = buildZip([{ name: "Annonces.csv", content: "é!#", modifiedAt: new Date(2026, 11, 17) }]);
    expect(zip.readUInt32LE(0)).toBe(0x04034b50);
    const nameLength = zip.readUInt16LE(26);
    const compressedSize = zip.readUInt32LE(18);
    expect(zip.subarray(30, 30 + nameLength).toString()).toBe("Annonces.csv");
    const data = inflateRawSync(zip.subarray(30 + nameLength, 30 + nameLength + compressedSize));
    expect(data.toString("utf8")).toBe("é!#");
    expect(zip.readUInt32LE(14)).toBe(crc32(Buffer.from("é!#")));
    expect(zip.readUInt32LE(zip.length - 22)).toBe(0x06054b50);
  });
});

describe("annonce de vente (Église Russe)", () => {
  const media = [makeMedia(2), makeMedia(1, { title: "Séjour" }), makeMedia(3, { kind: "plan" }), makeMedia(4, { content_type: "image/webp", cached_url: "https://cdn.example.com/p/4.webp" })];
  const result = buildPolirisListing({ listing: makeListing(), property: makeProperty(), media, context });

  it("passe les contrôles obligatoires", () => {
    expect(result.errors).toEqual([]);
  });

  it("garde une référence constante dérivée de l'annonce", () => {
    expect(result.reference).toBe("SILVAAAAAAAABB");
    expect(result.reference.length).toBeLessThanOrEqual(20);
    expect(buildPolirisReference({ id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", business_type: "rental" })).toBe("SILLAAAAAAAABB");
  });

  it("remplit identification, localisation et prix", () => {
    const f = result.fields;
    expect([f[1], f[3], f[4], f[5], f[6], f[8]]).toEqual(["140081", "vente", "appartement", "06000", "Nice", "19 Avenue Gay"]);
    expect(f[11]).toBe(195000);
    expect([f[298], f[299]]).toEqual([43.7034, 7.2552]);
  });

  it("déclare des honoraires à la charge du vendeur", () => {
    expect(result.fields[302]).toBe("2");
    expect(result.fields[15]).toBe(0);
    expect(result.fields[303]).toBeUndefined();
  });

  it("renseigne la copropriété et le DPE", () => {
    const f = result.fields;
    expect([f[258], f[259], f[260], f[261]]).toEqual([true, 40, 1735, false]);
    expect([f[176], f[177], f[178], f[179]]).toEqual([168, "D", 33, "D"]);
    expect([f[324], f[325], f[326], f[327], f[328]]).toEqual(["22/07/2026", "DPE_v07-2021", 610, 880, "01/01/2023"]);
  });

  it("raccourcit un titre trop long et nettoie le descriptif", () => {
    expect(result.fields[20]).toBe("Appartement 2 pièces 32,18 m²");
    expect(result.fields[21]).toContain("<br>");
    expect(String(result.fields[21])).not.toMatch(/["|]/);
  });

  it("place les photos dans l'ordre, puis les plans, sans le webp", () => {
    const f = result.fields;
    expect([f[85], f[86], f[87], f[88]]).toEqual([
      "https://cdn.example.com/p/1.jpg",
      "https://cdn.example.com/p/2.jpg",
      "https://cdn.example.com/p/3.jpg",
      undefined,
    ]);
    expect(f[94]).toBe("Séjour");
    expect(result.warnings.some((w) => w.includes("écarté"))).toBe(true);
  });

  it("renseigne contact, vidéo et mandat", () => {
    const f = result.fields;
    expect([f[105], f[106], f[112], f[142]]).toEqual(["0612345678", "Jordan Saiman", "177", "https://www.youtube.com/watch?v=abc"]);
  });
});

describe("honoraires acquéreur", () => {
  it("calcule le pourcentage et le prix hors honoraires", () => {
    const property = makeProperty({
      raw_payload: { ...(makeProperty().raw_payload as Record<string, unknown>), vendor_percentage: null, buyer_percentage: 5 },
    });
    const result = buildPolirisListing({ listing: makeListing({ price_amount: 210000 }), property, media: [], context });
    expect(result.fields[302]).toBe("1");
    expect(result.fields[15]).toBe(5);
    expect(result.fields[303]).toBe(200000);
  });

  it("écarte une vente sans charge des honoraires", () => {
    const property = makeProperty({
      raw_payload: { ...(makeProperty().raw_payload as Record<string, unknown>), vendor_percentage: null },
    });
    const result = buildPolirisListing({ listing: makeListing(), property, media: [], context });
    expect(result.errors).toContain("Charge des honoraires (acquéreur ou vendeur) non renseignée.");
  });
});

describe("annonce de location", () => {
  const property = makeProperty({
    kind: "rental",
    negotiation: "let",
    raw_payload: {
      price: { amount: 950 },
      price_recurring_costs: { amount: 50 },
      buyer_fixed_fee: { amount: 264 },
      price_inventory_report_cost: { amount: 66 },
      price_guarantee: { amount: 900 },
      features: { comfort: { furnished: true } },
    },
  });
  const result = buildPolirisListing({
    listing: makeListing({ business_type: "rental", price_amount: 950 }),
    property,
    media: [makeMedia(1)],
    context,
  });

  it("publie le loyer charges comprises et les mentions ALUR", () => {
    const f = result.fields;
    expect(result.errors).toEqual([]);
    expect([f[3], f[11], f[13], f[23], f[331]]).toEqual(["location", 950, true, 50, 900]);
    expect([f[15], f[306], f[161], f[26], f[304]]).toEqual([330, 66, 900, true, "2"]);
  });
});

describe("contrôles bloquants", () => {
  it("écarte une annonce sans code postal ni descriptif", () => {
    const result = buildPolirisListing({
      listing: makeListing({ postal_code: null }),
      property: makeProperty({ postal_code: "06", description: "" }),
      media: [],
      context,
    });
    expect(result.errors).toEqual(expect.arrayContaining(["Code postal absent ou incomplet.", "Descriptif absent ou trop court."]));
  });

  it("écarte un logement sans DPE ni GES", () => {
    const sansDpe = buildPolirisListing({
      listing: makeListing(),
      property: makeProperty({ legal: {} }),
      media: [],
      context,
    });
    expect(sansDpe.errors).toContain("Étiquette DPE absente (ni classe A à G, ni « non soumis »).");
  });

  it("n'exige pas de DPE pour un parking", () => {
    const parking = buildPolirisListing({
      listing: makeListing({ property_type: "parking" }),
      property: makeProperty({ legal: {}, property_type: "parking" }),
      media: [],
      context,
    });
    expect(parking.errors.some((e) => e.startsWith("Étiquette DPE"))).toBe(false);
  });
});
