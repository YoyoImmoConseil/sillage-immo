import { describe, expect, it } from "vitest";
import { BIENICI_AGENCY_TECH_ID, adaptForBienici, buildBieniciAgencesCsv } from "@/lib/portals/bienici/feed";
import { serializePolirisLine } from "@/lib/portals/poliris/format";
import { buildPolirisListing } from "@/lib/portals/poliris/mapper";
import { makeListing, makeMedia, makeProperty } from "./fixtures";

const context = { agencyId: BIENICI_AGENCY_TECH_ID, siteUrl: "https://www.sillage-immo.com", feeScaleUrl: null };

describe("agences.csv", () => {
  const csv = buildBieniciAgencesCsv({ siteUrl: "https://www.sillage-immo.com" });
  const [header, row] = csv.split("\r\n");

  it("a l'en-tête exact de la spécification, séparé par des points-virgules", () => {
    expect(header).toBe(
      "techId;name;corporateName;street;postalCode;city;rcs;siret;cardNumber;network;contactFirstName;contactLastName;phone;fax;email;logoUrl;saleEmail;salePhone;rentalEmail;rentalPhone;website"
    );
  });

  it("décrit l'agence avec le techId repris dans les annonces", () => {
    const cells = row.slice(1, -1).split('";"');
    expect(cells).toHaveLength(21);
    expect(cells[0]).toBe(BIENICI_AGENCY_TECH_ID);
    expect(cells[3]).toBe("35 rue Arson");
    expect(cells[8]).toBe("CPI 0605 2018 000 036 059");
  });
});

describe("annonces Bien'ici", () => {
  it("met le techId au champ 1 et n'ajoute pas de !# après le dernier champ", () => {
    const result = adaptForBienici(
      buildPolirisListing({ listing: makeListing(), property: makeProperty(), media: [makeMedia(1)], context })
    );
    expect(result.errors).toEqual([]);
    expect(result.fields[1]).toBe(BIENICI_AGENCY_TECH_ID);
    const line = serializePolirisLine(result.fields, { trailingSeparator: false });
    expect(line.endsWith('"')).toBe(true);
    expect(line.split('"!#"')).toHaveLength(334);
  });

  it("retire les photos GIF et remonte les suivantes", () => {
    const result = adaptForBienici(
      buildPolirisListing({
        listing: makeListing(),
        property: makeProperty(),
        media: [
          makeMedia(1, { content_type: "image/gif", cached_url: "https://cdn.example.com/p/1.gif" }),
          makeMedia(2),
        ],
        context,
      })
    );
    expect(result.fields[85]).toBe("https://cdn.example.com/p/2.jpg");
    expect(result.fields[86]).toBeUndefined();
    expect(result.warnings).toContain("1 photo(s) retirée(s) : Bien'ici n'accepte que JPG, JPEG et PNG.");
  });

  it("écarte une location classée G", () => {
    const property = makeProperty({
      kind: "rental",
      negotiation: "let",
      raw_payload: { price: { amount: 950 }, price_recurring_costs: { amount: 50 }, buyer_fixed_fee: { amount: 264 } },
    });
    const legal = property.legal as { energy: Record<string, unknown> };
    const result = adaptForBienici(
      buildPolirisListing({
        listing: makeListing({ business_type: "rental", price_amount: 950 }),
        property: { ...property, legal: { ...legal, energy: { ...legal.energy, dpe: "G" } } },
        media: [],
        context,
      })
    );
    expect(result.errors).toContain("Location classée G au DPE : écartée par Bien'ici.");
  });
});
