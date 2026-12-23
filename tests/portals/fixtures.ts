import type { Database } from "@/types/db/supabase";

type ListingRow = Database["public"]["Tables"]["property_listings"]["Row"];
type PropertyRow = Database["public"]["Tables"]["properties"]["Row"];
type MediaRow = Database["public"]["Tables"]["property_media"]["Row"];

export const STAMP = "2026-01-01T00:00:00.000Z";

export const makeProperty = (overrides: Partial<PropertyRow> = {}): PropertyRow =>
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
    commercial_advice: null,
    commercial_advice_updated_at: null,
    commercial_advice_updated_by: null,
    ...overrides,
  }) as PropertyRow;

export const makeListing = (overrides: Partial<ListingRow> = {}): ListingRow =>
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

export const makeMedia = (ordinal: number, overrides: Partial<MediaRow> = {}): MediaRow =>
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
