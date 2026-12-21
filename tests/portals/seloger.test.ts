import { describe, expect, it } from "vitest";
import { buildSelogerClassified } from "@/lib/portals/seloger/classified";
import { makeListing, makeMedia, makeProperty } from "./fixtures";

const context = { siteUrl: "https://www.sillage-immo.com", feeScaleUrl: null };
const read = (root: unknown, path: string) =>
  path.split(".").reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], root);

describe("annonce SeLoger de vente", () => {
  const result = buildSelogerClassified({
    listing: makeListing(),
    property: makeProperty(),
    media: [makeMedia(2), makeMedia(1, { title: "Séjour" })],
    context,
  });
  const data = result.payload.data;

  it("passe les contrôles et vise le portail SeLoger", () => {
    expect(result.errors).toEqual([]);
    expect(result.payload.portals).toEqual(["SL"]);
    expect([data.estateType, data.distributionType]).toEqual(["APARTMENT", "BUY"]);
  });

  it("donne l'adresse exacte, le GPS et la surface dans overallSpace", () => {
    expect(data.location).toMatchObject({
      country: "FR",
      postalcode: "06000",
      city: "Nice",
      street: "Avenue Gay",
      houseNumber: "19",
      floorNumber: 4,
      geometry: { type: "Point", coordinates: [7.2552, 43.7034] },
    });
    expect(read(data, "spaces.overallSpace")).toBe(32.18);
    expect(read(data, "spaces.spaceMeasureUnit")).toBe("SQUARE_METER");
  });

  it("envoie le prix et le DPE complet (lettre et valeur)", () => {
    expect(read(data, "prices.buy.price.amount")).toBe(195000);
    expect(read(data, "energy.countrySpecific.fr.energyCertificate")).toMatchObject({
      certificateType: "DPE_V07_2021",
      efficiencyClass: "D",
      overallEnergyNeed: 168,
      GHGEmissionClass: "D",
      GHGEmission: 33,
      releaseDate: "2026-07-22",
    });
  });

  it("identifie l'annonce de façon stable", () => {
    expect(read(data, "metaData.source")).toEqual({
      sourceSystem: "SillageImmo",
      sourceSystemVersion: "1.0.0",
      offererMarketingKey: "SILVAAAAAAAABB",
      offererEstateId: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
    });
  });

  it("met les photos dans l'ordre, la première en couverture, avec horodatage", () => {
    expect(result.payload.media?.[0]).toMatchObject({
      mediaType: "PICTURE",
      category: "COVER_PICTURE",
      title: "Séjour",
      url: "https://cdn.example.com/p/1.jpg?timestamp=2026-01-01T00%3A00%3A00",
    });
    expect(result.payload.media).toHaveLength(2);
  });
});

describe("annonce SeLoger de location", () => {
  const result = buildSelogerClassified({
    listing: makeListing({ business_type: "rental", price_amount: 950 }),
    property: makeProperty({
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
    }),
    media: [makeMedia(1)],
    context,
  });

  it("donne loyer hors charges, charges, honoraires et dépôt", () => {
    const data = result.payload.data;
    expect(result.errors).toEqual([]);
    expect(data.distributionType).toBe("RENT");
    expect(read(data, "prices.rent.baseRent.amount")).toBe(900);
    expect(read(data, "prices.rent.totalRent.amount")).toBe(950);
    expect(read(data, "prices.rent.operatingCosts.amount")).toBe(50);
    expect(read(data, "prices.brokerageFee.amount")).toBe(330);
    expect(read(data, "prices.rent.depositNote.fr")).toBe("900 €");
    expect(read(data, "features.furnished")).toBe("FULL");
    expect(String(read(data, "prices.priceNote.fr"))).toContain("dont 66 € TTC d'état des lieux");
  });
});

describe("contrôles SeLoger", () => {
  it("écarte un DPE sans valeur", () => {
    const property = makeProperty();
    const legal = property.legal as { energy: Record<string, unknown> };
    const result = buildSelogerClassified({
      listing: makeListing(),
      property: makeProperty({ legal: { ...legal, energy: { ...legal.energy, epc_value: null } } }),
      media: [],
      context,
    });
    expect(result.errors).toContain("DPE incomplet : lettre A à G et valeur exigées.");
  });

  it("écarte un bien « non soumis » pendant les tests", () => {
    const property = makeProperty();
    const legal = property.legal as { energy: Record<string, unknown> };
    const result = buildSelogerClassified({
      listing: makeListing(),
      property: makeProperty({ legal: { ...legal, energy: { ...legal.energy, dpe: "NS", greenhouse_emissions: "NS" } } }),
      media: [],
      context,
    });
    expect(result.errors).toContain("DPE incomplet : lettre A à G et valeur exigées.");
  });

  it("écarte une annonce sans rue", () => {
    const result = buildSelogerClassified({
      listing: makeListing(),
      property: makeProperty({ street: null, street_number: null }),
      media: [],
      context,
    });
    expect(result.errors).toContain("Rue absente : SeLoger demande l'adresse exacte.");
  });
});
