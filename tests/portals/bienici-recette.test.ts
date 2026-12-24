/**
 * Sécurité du dépôt de recette Bien'ici. Tests 100 % locaux : base, FTP et
 * authentification simulés, données fictives (aucun accès réseau).
 */
import { inflateRawSync } from "node:zlib";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeListing, makeMedia, makeProperty } from "./fixtures";

// ---------- simulations ----------
const env = {
  BIENICI_FEED_MODE: "recette",
  BIENICI_ACCOUNT_CONFIRMED: "true",
  BIENICI_RECETTE_LISTING_IDS: "",
  BIENICI_FTP_HOST: "ftp.example.invalid",
  BIENICI_FTP_USER: "fictif",
  BIENICI_FTP_PASSWORD: "fictif",
  PUBLIC_SITE_URL: "https://www.sillage-immo.com",
  AGENCY_FEE_SCALE_URL: "",
};
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env/server", () => ({ serverEnv: env }));
vi.mock("@/lib/admin/auth", () => ({
  getAdminRequestContext: async () => ({ role: "administrateur" }),
  hasAdminPermission: () => true,
}));

type Row = Record<string, unknown>;
const db: Record<string, Row[]> = { property_listings: [], properties: [], property_media: [] };
/** Simule une source qui renvoie moins de lignes que son comptage (troncature). */
const faults = { maxRowsPerQuery: Infinity, countOffset: 0 };
vi.mock("@/lib/supabase/admin", () => {
  const from = (table: string) => {
    const state: { filters: Array<(row: Row) => boolean>; range?: [number, number]; count: boolean; limit?: number } = {
      filters: [],
      count: false,
    };
    const builder: Record<string, unknown> = {};
    Object.assign(builder, {
      select: (_columns: string, options?: { count?: string }) => {
        state.count = options?.count === "exact";
        return builder;
      },
      eq: (column: string, value: unknown) => {
        state.filters.push((row) => row[column] === value);
        return builder;
      },
      in: (column: string, values: unknown[]) => {
        state.filters.push((row) => values.includes(row[column]));
        return builder;
      },
      order: () => builder,
      range: (fromIndex: number, toIndex: number) => {
        state.range = [fromIndex, toIndex];
        return builder;
      },
      limit: (n: number) => {
        state.limit = n;
        return builder;
      },
      then: (resolve: (v: unknown) => void) => {
        const rows = (db[table] ?? []).filter((row) => state.filters.every((filter) => filter(row)));
        const sorted = [...rows].sort((a, b) => String(a.id).localeCompare(String(b.id)));
        let page = state.range ? sorted.slice(state.range[0], state.range[1] + 1) : sorted;
        if (state.limit) page = page.slice(0, state.limit);
        page = page.slice(0, faults.maxRowsPerQuery);
        resolve({ data: page, error: null, count: state.count ? rows.length + faults.countOffset : null });
      },
    });
    return builder;
  };
  return { supabaseAdmin: { from } };
});

const ftp = { uploads: [] as Array<{ name: string; bytes: Buffer }>, renames: [] as string[][], connects: 0 };
vi.mock("basic-ftp", () => ({
  Client: class {
    async access() {
      ftp.connects += 1;
    }
    async uploadFrom(stream: AsyncIterable<Buffer>, name: string) {
      const chunks: Buffer[] = [];
      for await (const chunk of stream) chunks.push(Buffer.from(chunk));
      ftp.uploads.push({ name, bytes: Buffer.concat(chunks) });
    }
    async rename(fromName: string, toName: string) {
      ftp.renames.push([fromName, toName]);
    }
    async list() {
      return [{ name: "sillage.zip", size: ftp.uploads.at(-1)?.bytes.length ?? 0 }];
    }
    close() {}
  },
}));

// ---------- outils ----------
const readZip = (zip: Buffer) => {
  const entries = new Map<string, string>();
  let offset = 0;
  while (zip.readUInt32LE(offset) === 0x04034b50) {
    const method = zip.readUInt16LE(offset + 8);
    const size = zip.readUInt32LE(offset + 18);
    const nameLength = zip.readUInt16LE(offset + 26);
    const extraLength = zip.readUInt16LE(offset + 28);
    const name = zip.subarray(offset + 30, offset + 30 + nameLength).toString("utf8");
    const start = offset + 30 + nameLength + extraLength;
    const raw = zip.subarray(start, start + size);
    entries.set(name, (method === 8 ? inflateRawSync(raw) : raw).toString("utf8"));
    offset = start + size;
  }
  return entries;
};
const sha256 = (buffer: Buffer) => createHash("sha256").update(buffer).digest("hex");
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SALE = uuid(101);
const RENTAL = uuid(102);

const seedSaleAndRental = () => {
  db.properties = [
    makeProperty({ id: uuid(1), street: "Rue Fictive", street_number: "1" }),
    makeProperty({
      id: uuid(2),
      kind: "rental",
      negotiation: "let",
      street: "Avenue Imaginaire",
      street_number: "2",
      raw_payload: { price: { amount: 950 }, price_recurring_costs: { amount: 50 }, buyer_fixed_fee: { amount: 264 } },
    }),
  ];
  db.property_listings = [
    makeListing({ id: SALE, property_id: uuid(1) }),
    makeListing({ id: RENTAL, property_id: uuid(2), business_type: "rental", price_amount: 950 }),
  ];
  db.property_media = [makeMedia(1, { property_id: uuid(1) }), makeMedia(2, { property_id: uuid(2) })];
  env.BIENICI_RECETTE_LISTING_IDS = `${SALE},${RENTAL}`;
};

const route = () => import("@/app/api/admin/portals/bienici/route");
const preview = async () => (await (await route()).GET(new Request("http://local/api"))).json();
const post = async (body: unknown) =>
  (await route()).POST(new Request("http://local/api", { method: "POST", body: JSON.stringify(body) }));
const validatedBody = async () => {
  const view = await preview();
  return { action: "upload", zipSha256: view.manifest.zipSha256, listingIds: view.manifest.includedListingIds };
};

beforeEach(() => {
  Object.assign(env, { BIENICI_FEED_MODE: "recette", BIENICI_ACCOUNT_CONFIRMED: "true", BIENICI_RECETTE_LISTING_IDS: "" });
  Object.assign(faults, { maxRowsPerQuery: Infinity, countOffset: 0 });
  db.property_listings = [];
  db.properties = [];
  db.property_media = [];
  ftp.uploads = [];
  ftp.renames = [];
  ftp.connects = 0;
});

describe("archive de recette", () => {
  it("ne contient que la vente et la location fictives de la liste de recette", async () => {
    seedSaleAndRental();
    // une vraie annonce publiée, hors liste : elle ne doit jamais partir
    db.properties.push(makeProperty({ id: uuid(9) }));
    db.property_listings.push(makeListing({ id: uuid(109), property_id: uuid(9) }));

    const response = await post(await validatedBody());
    expect(response.status).toBe(200);
    expect(ftp.uploads).toHaveLength(1);
    const files = readZip(ftp.uploads[0].bytes);
    expect([...files.keys()]).toEqual(["agences.csv", "annonces.csv"]);
    const lines = files.get("annonces.csv")!.split("\r\n").filter(Boolean);
    expect(lines).toHaveLength(2);
    expect(lines.join("\n")).not.toContain(uuid(109).slice(-6));
  });

  it("sans liste de recette, rien n'est lu ni déposé (aucun repli sur toutes les annonces)", async () => {
    seedSaleAndRental();
    env.BIENICI_RECETTE_LISTING_IDS = "";
    const response = await post({ action: "upload", zipSha256: "0".repeat(64), listingIds: [] });
    expect(response.status).toBe(500);
    expect((await response.json()).message).toContain("BIENICI_RECETTE_LISTING_IDS est vide");
    expect(ftp.connects).toBe(0);
  });

  it("refuse plus de 5 annonces de recette", async () => {
    env.BIENICI_RECETTE_LISTING_IDS = [1, 2, 3, 4, 5, 6].map((n) => uuid(200 + n)).join(",");
    const response = await post({ action: "upload", zipSha256: "0".repeat(64), listingIds: [] });
    expect(response.status).toBe(500);
    expect(ftp.connects).toBe(0);
  });
});

describe("dépôt impossible quand le flux n'est pas exactement celui attendu", () => {
  it("inventaire vide : bloqué", async () => {
    env.BIENICI_RECETTE_LISTING_IDS = SALE; // annonce absente de la base
    const view = await preview();
    expect(view.blockingReasons.join(" ")).toContain("Flux vide");
    const response = await post({ action: "upload", zipSha256: view.manifest.zipSha256, listingIds: [] });
    expect(response.status).toBe(409);
    expect(ftp.connects).toBe(0);
  });

  it("source tronquée (moins de lignes que le comptage) : bloqué", async () => {
    seedSaleAndRental();
    const body = await validatedBody();
    faults.maxRowsPerQuery = 1;
    const response = await post(body);
    expect(response.status).toBe(500);
    expect((await response.json()).message).toContain("Lecture incomplète");
    expect(ftp.connects).toBe(0);
  });

  it("lecture paginée : plus de 200 annonces sont toutes lues", async () => {
    const { loadAllPublishedListings } = await import("@/services/portals/poliris-feed.service");
    db.property_listings = Array.from({ length: 205 }, (_, i) => makeListing({ id: uuid(1000 + i), property_id: uuid(1) }));
    const rows = await loadAllPublishedListings({ pageSize: 50 });
    expect(rows).toHaveLength(205);
  });

  it("annonce attendue manquante (dépubliée) : bloqué", async () => {
    seedSaleAndRental();
    db.property_listings[1].is_published = false;
    const view = await preview();
    expect(view.blockingReasons.join(" ")).toContain(`${RENTAL} introuvable ou non publiée`);
    expect((await post({ action: "upload", zipSha256: view.manifest.zipSha256, listingIds: [SALE] })).status).toBe(409);
    expect(ftp.connects).toBe(0);
  });

  it("annonce écartée pour disponibilité non publique : tracée et bloquante", async () => {
    seedSaleAndRental();
    db.properties[1].availability_status = "under_option";
    const view = await preview();
    expect(view.skipped).toHaveLength(1);
    expect(view.blockingReasons.join(" ")).toContain("non publique");
    expect((await post(await validatedBody())).status).toBe(409);
    expect(ftp.connects).toBe(0);
  });

  it("annonce écartée par un contrôle (DPE manquant) : bloquant", async () => {
    seedSaleAndRental();
    db.properties[1].legal = {};
    const view = await preview();
    expect(view.excluded).toHaveLength(1);
    expect(view.blockingReasons.join(" ")).toContain(`${RENTAL} écartée`);
    expect((await post(await validatedBody())).status).toBe(409);
    expect(ftp.connects).toBe(0);
  });
});

describe("le zip transmis est exactement celui validé", () => {
  it("deux aperçus successifs donnent la même empreinte (zip déterministe)", async () => {
    seedSaleAndRental();
    const a = await preview();
    const b = await preview();
    expect(a.manifest.zipSha256).toBe(b.manifest.zipSha256);
    expect(a.manifest.includedListingIds).toEqual([SALE, RENTAL].sort());
  });

  it("le fichier déposé a l'empreinte du manifeste validé", async () => {
    seedSaleAndRental();
    const body = await validatedBody();
    expect((await post(body)).status).toBe(200);
    expect(sha256(ftp.uploads[0].bytes)).toBe(body.zipSha256);
    expect(ftp.renames).toEqual([["sillage.zip.part", "sillage.zip"]]);
  });

  it("une modification entre l'aperçu et le dépôt est refusée", async () => {
    seedSaleAndRental();
    const body = await validatedBody();
    db.property_listings[0].price_amount = 123456;
    const response = await post(body);
    expect(response.status).toBe(409);
    expect((await response.json()).differences.join(" ")).toContain("empreinte différente");
    expect(ftp.connects).toBe(0);
  });

  it("un dépôt sans manifeste validé est refusé", async () => {
    seedSaleAndRental();
    expect((await post({ action: "upload" })).status).toBe(400);
    expect(ftp.connects).toBe(0);
  });
});

describe("dépôt hors recette : refus", () => {
  it.each(["off", "production", "", "RECETTE"])("mode « %s » refusé sans connexion FTP", async (mode) => {
    seedSaleAndRental();
    const body = await validatedBody();
    env.BIENICI_FEED_MODE = mode;
    expect((await post(body)).status).toBe(409);
    expect(ftp.connects).toBe(0);
  });

  it.each(["", "false", "TRUE", "oui"])("isolement non confirmé (« %s ») : refusé", async (value) => {
    seedSaleAndRental();
    const body = await validatedBody();
    env.BIENICI_ACCOUNT_CONFIRMED = value;
    expect((await post(body)).status).toBe(409);
    expect(ftp.connects).toBe(0);
  });

  it("le transport FTP refuse aussi seul, sans passer par la route", async () => {
    env.BIENICI_ACCOUNT_CONFIRMED = "";
    const { uploadBieniciZip } = await import("@/services/portals/bienici/ftp");
    await expect(uploadBieniciZip(Buffer.from("x"))).rejects.toThrow("verrouillé");
    expect(ftp.connects).toBe(0);
  });
});

describe("maintien de la passerelle actuelle", () => {
  it("le code Bien'ici ne touche ni au CRM actuel ni à sa multidiffusion", () => {
    const files = [
      "lib/portals/bienici/feed.ts",
      "lib/portals/bienici/manifest.ts",
      ...readdirSync("services/portals/bienici").map((name) => join("services/portals/bienici", name)),
      "app/api/admin/portals/bienici/route.ts",
    ];
    for (const file of files) {
      expect(readFileSync(file, "utf8")).not.toMatch(/sweepbright|ubiflow/i);
    }
  });

  it("par défaut (variables absentes) le dépôt est désactivé", async () => {
    const source = readFileSync("lib/env/server.ts", "utf8");
    expect(source).toContain('BIENICI_FEED_MODE: process.env.BIENICI_FEED_MODE ?? "off"');
    expect(source).toContain('BIENICI_ACCOUNT_CONFIRMED: process.env.BIENICI_ACCOUNT_CONFIRMED ?? ""');
  });
});
