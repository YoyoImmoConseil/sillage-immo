import { describe, expect, it, vi } from "vitest";
import { buildCommercialSheetContent, type SheetContact } from "@/lib/fiche-commerciale/content";
import { DESCRIPTION_SIZE, PHOTO_HEIGHT, computeSheetLayout, px, type SheetLayoutInput } from "@/lib/fiche-commerciale/layout";
import { buildSheetTitle, displayQuartier, shortSheetTitle } from "@/lib/fiche-commerciale/title";
import { wrapPrintText } from "@/services/print/text-metrics";
import type { Database } from "@/types/db/supabase";

vi.mock("server-only", () => ({}));

type PropertyRow = Database["public"]["Tables"]["properties"]["Row"];
const amount = (value: number) => ({ amount: value });

const rawPayload = {
  price: amount(99000),
  vendor_percentage: 7,
  buyer_percentage: null,
  sizes: { liveable_area: { size: 17 }, loi_carrez_area: { size: 16.55 } },
  bedrooms: 0,
  bathrooms: 0,
  living_rooms: 1,
  shower_rooms: 1,
  toilets: 1,
  amenities: [],
  features: {
    heating_cooling: { air_conditioning: true, individual_heating: true, central_heating: false },
    energy: { electricity: true, gas: false },
    ecology: { double_glazing: true },
  },
  building: { construction: { year: 1910, residential_lots: 15 }, units_of_building: 15, number_of_floor_building: 2 },
  price_property_taxes: amount(490),
  price_yearly_budgeted_building_costs: amount(290),
  occupancy: { occupied: false, current_rent: amount(495) },
};

const makeProperty = (overrides: Partial<PropertyRow> = {}, raw: Record<string, unknown> = {}) =>
  ({
    id: "prop-1",
    negotiation: "sale",
    title: "NICE MANTÉGA – Studio avec entrée indépendante au calme",
    description: "NICE – MANTÉGA :\n\nUn studio au calme.",
    property_type: "apartment",
    availability_status: "available",
    general_condition: "good",
    postal_code: "06100",
    city: "Nice",
    living_area: 17,
    plot_area: null,
    bedrooms: 0,
    bathrooms: 0,
    rooms: 1,
    floor: 0,
    has_terrace: false,
    has_elevator: false,
    virtual_tour_url: "https://example.com/3d",
    legal: {
      energy: {
        dpe: "C",
        epc_value: 212,
        co2_emissions: 7,
        greenhouse_emissions: "A",
        estimated_energy_costs: { year: 2023, minimum: amount(390), maximum: amount(610) },
      },
      regulations: { ongoing_litigation: false },
    },
    metadata: {},
    vitrine_highlights: ["Bâtisse niçoise"],
    vitrine_quartier: "Mantéga",
    commercial_advice: null,
    ...overrides,
    raw_payload: { ...rawPayload, ...raw },
  }) as unknown as PropertyRow;

const LISTING = { price_amount: 99000, canonical_path: "/06100/abc", is_published: true, publication_status: "active" as const };
const CONTACT: SheetContact = { name: "Camille Test", mobile: "06 12 34 56 78", email: "camille@example.com", slug: "test-camille" };

const build = (property = makeProperty(), contact = CONTACT, listing: typeof LISTING | null = LISTING) =>
  buildCommercialSheetContent({ property, listing, contact, siteUrl: "https://sillage-immo.com/" });

describe("contenu de la fiche commerciale", () => {
  it("assemble une fiche complète sans blocage", () => {
    const { content, errors, warnings } = build();
    expect(errors).toEqual([]);
    expect(warnings).toEqual([]);
    expect(content.kicker).toBe("À VENDRE · NICE · MANTÉGA (06100)");
    expect(content.title).toBe("Studio avec entrée indépendante au calme");
    expect(content.galleryTitle).toBe("Studio avec entrée indépendante au calme · Nice Mantéga");
    expect(content.description).toBe("NICE – MANTÉGA : Un studio au calme.");
    expect(content.agencyPhone).toBe("04 23 45 04 85");
    expect(content.footer.endsWith("Document non contractuel")).toBe(true);
  });

  it("n'écrit que les faits positifs", () => {
    const facts = build().content.facts.map((line) => line.replace(/\u00a0/g, " "));
    expect(facts).toEqual(
      expect.arrayContaining([
        "Surface Carrez : 16,55 m²",
        "1 pièce",
        "1 salle d’eau · 1 WC",
        "Rez-de-chaussée · construction 1910",
        "Chauffage : individuel",
        "Énergie : électricité",
        "Climatisation · double vitrage",
        "Taxe foncière : 490 €/an",
      ])
    );
    const text = facts.join("\n");
    expect(text).not.toMatch(/chambre|salle de bains|ascenseur|balcon|parking|Loyer|gaz|: 0|non/i);
  });

  it("affiche le loyer seulement si le bien est occupé", () => {
    const occupied = build(makeProperty({}, { occupancy: { occupied: true, current_rent: amount(808.18) } }));
    expect(occupied.content.facts.at(-1)?.replace(/\u00a0/g, " ")).toBe("Loyer actuel : 808,18 €/mois");
  });

  it("fait suivre le contact au QR et au texte", () => {
    expect(build().content.qrUrl).toBe("https://sillage-immo.com/06100/abc?conseiller=test-camille");
    const other = build(makeProperty(), { name: "Dominique Test", mobile: null, email: "dom@example.com", slug: "test-dominique" });
    expect(other.content.qrUrl).toContain("?conseiller=test-dominique");
    expect(other.content.callToAction).toContain("appelez Dominique Test au 04 23 45 04 85");
    expect(other.warnings.join()).toMatch(/pas de téléphone mobile/);
  });

  it.each([
    ["location", makeProperty({ negotiation: "let" }), /réservée aux ventes/],
    ["compromis signé", makeProperty({ availability_status: "under_contract" }), /under_contract/],
    ["vendu", makeProperty({ availability_status: "sold" }), /réservée aux ventes en cours/],
    ["descriptif vide", makeProperty({ description: " " }), /Descriptif absent/],
    ["DPE absent", makeProperty({ legal: { regulations: { ongoing_litigation: false } } as never }), /DPE/],
    ["charge acquéreur", makeProperty({}, { vendor_percentage: null, buyer_percentage: 5 }), /charge acquéreur/],
  ])("bloque : %s", (_label, property, expected) => {
    expect(build(property).errors.join("\n")).toMatch(expected);
  });

  it("bloque sans prix ni page publique", () => {
    const { errors } = build(makeProperty({}, { price: null }), CONTACT, null);
    expect(errors.join("\n")).toMatch(/Prix de vente absent/);
    expect(errors.join("\n")).toMatch(/page publique/);
  });
});

describe("titre de la fiche", () => {
  it.each([
    ["NICE GIOFFREDO – 4 PIÈCES 108 M² – FORT POTENTIEL", "Coulée Verte", "4 pièces 108 m² – Fort potentiel"],
    ["Nice – Palais des Expositions | 3 pièces vendu loué", "Palais des Expositions", "3 pièces vendu loué"],
    ["NICE – AVENUE PAUL ARÈNE – Studio lumineux", "PARC IMPERIAL", "Avenue Paul Arène – Studio lumineux"],
    ["NICE MUSICIENS – 5P bourgeois", null, "MUSICIENS – 5P bourgeois"],
  ])("%s", (title, quartier, expected) => {
    expect(buildSheetTitle({ title, city: "Nice", quartier }).toLowerCase()).toBe(expected.toLowerCase());
  });

  it("raccourcit le titre et met le quartier en casse normale", () => {
    expect(shortSheetTitle("4 pièces – Fort potentiel")).toBe("4 pièces");
    expect(displayQuartier("PALAIS DES EXPOSITIONS")).toBe("Palais des Expositions");
    expect(displayQuartier("Mantéga")).toBe("Mantéga");
  });
});

describe("mise en page", () => {
  const input = (length: number, advice: string | null = null): SheetLayoutInput => {
    const words = "Un appartement lumineux au calme avec terrasse et vue dégagée sur la ville ";
    return {
      description: words.repeat(Math.ceil(length / words.length)).slice(0, length).trim(),
      advice,
      highlights: ["Bâtisse niçoise", "Au calme"],
      facts: ["Surface habitable : 17 m²", "1 pièce"],
      energyParagraph: "Montant estimé des dépenses annuelles d’énergie pour un usage standard. ".repeat(4).trim(),
      hasScales: true,
      wrap: (text, size, width) => wrapPrintText("text-regular", text, size, width),
      wrapHighlight: (text, size, width) => wrapPrintText("sans-regular", text, size, width),
    };
  };

  it("imprime un texte court à 11 pt sous une photo pleine hauteur", () => {
    const layout = computeSheetLayout(input(400));
    expect(layout).toMatchObject({ descriptionSize: 11, photoHeight: PHOTO_HEIGHT.max, excessCharacters: 0 });
  });

  it("réduit d'abord le corps, puis la photo, sans jamais passer sous 9 pt ni 240 px", () => {
    const layouts = Array.from({ length: 30 }, (_, index) => computeSheetLayout(input(300 + index * 100)));
    layouts.forEach((layout, index) => {
      expect(layout.descriptionSize).toBeGreaterThanOrEqual(DESCRIPTION_SIZE.min);
      expect(layout.photoHeight).toBeGreaterThanOrEqual(px(240) - 1e-6);
      if (layout.photoHeight < PHOTO_HEIGHT.max) expect(layout.descriptionSize).toBe(DESCRIPTION_SIZE.min);
      if (layout.excessCharacters > 0) expect(layout.photoHeight).toBeCloseTo(PHOTO_HEIGHT.min);
      if (index > 0) expect(layout.descriptionSize).toBeLessThanOrEqual(layouts[index - 1].descriptionSize);
    });
  });

  it("ne perd aucun caractère et chiffre exactement l'excédent", () => {
    const long = input(3000, "Un avis du conseiller.");
    const layout = computeSheetLayout(long);
    expect(layout.excessCharacters).toBeGreaterThan(0);
    expect([...layout.descriptionLines, ...layout.overflowLines].join(" ")).toBe(long.description);
    const shortened = long.description.slice(0, long.description.length - layout.excessCharacters - 1);
    expect(computeSheetLayout({ ...long, description: shortened }).excessCharacters).toBe(0);
  });
});
