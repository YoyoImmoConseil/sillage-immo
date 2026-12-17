import { beforeEach, describe, expect, it, vi } from "vitest";

const chatMock = vi.fn();
const embeddingMock = vi.fn();
vi.mock("@/lib/ai/openai", () => ({
  callOpenAiChat: (...args: unknown[]) => chatMock(...args),
  callOpenAiEmbedding: (...args: unknown[]) => embeddingMock(...args),
}));

import { decideSend, strictestClass } from "@/lib/ai/data-classification";
import { createPseudonymizer } from "@/lib/ai/pseudonymize";
import {
  callModelChat,
  callModelEmbedding,
  ModelGatewayRefusal,
} from "@/lib/ai/model-gateway";

const chatResult = (content: string) => ({
  content,
  model: "test",
  finishReason: "stop",
  usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
  costMicros: 0,
  rawPayload: {},
});

beforeEach(() => {
  chatMock.mockReset();
  embeddingMock.mockReset();
});

describe("classification des données", () => {
  it("donne à une information dérivée la classe la plus stricte de ses sources", () => {
    expect(strictestClass(["metier", "personnelle"])).toBe("personnelle");
    expect(strictestClass(["personnelle", "locale", "metier"])).toBe("locale");
    expect(strictestClass(["locale", "interdite"])).toBe("interdite");
    expect(strictestClass([])).toBe("personnelle");
  });

  it("n'envoie jamais au cloud une donnée interdite ou réservée au local", () => {
    expect(decideSend("interdite", "cloud")).toEqual({
      allowed: false,
      reason: "classe_interdite",
    });
    expect(decideSend("interdite", "local")).toEqual({
      allowed: false,
      reason: "classe_interdite",
    });
    expect(decideSend("locale", "cloud")).toEqual({
      allowed: false,
      reason: "reserve_au_local",
    });
    expect(decideSend("locale", "local")).toEqual({
      allowed: true,
      pseudonymize: false,
    });
    expect(decideSend("personnelle", "cloud")).toEqual({
      allowed: true,
      pseudonymize: true,
    });
    expect(decideSend("metier", "cloud")).toEqual({
      allowed: true,
      pseudonymize: false,
    });
  });
});

describe("pseudonymisation", () => {
  it("remplace les valeurs connues par des jetons et sait les rétablir", () => {
    const p = createPseudonymizer([
      { kind: "personne", value: "Marie Dupont" },
      { kind: "personne", value: "Dupont" },
      { kind: "mail", value: "marie.dupont@example.com" },
      { kind: "telephone", value: null },
    ]);
    const masked = p.apply(
      "Marie Dupont (marie.dupont@example.com) rappelle ; Mme DUPONT vend.",
    );
    expect(masked).toBe(
      "[personne 1] ([mail 1]) rappelle ; Mme [personne 2] vend.",
    );
    expect(p.restore("Bonjour [personne 1]")).toBe("Bonjour Marie Dupont");
    expect(p.trackedCount).toBe(3);
  });

  it("masque mails, téléphones et IBAN inconnus dans le texte libre", () => {
    const p = createPseudonymizer();
    const masked = p.apply(
      "Joignable au 06 12 34 56 78 ou a@b.fr, IBAN FR76 3000 6000 0112 3456 7890 189.",
    );
    expect(masked).not.toMatch(/06 12|a@b\.fr|FR76/);
    expect(masked).toContain("[iban masqué]");
  });
});

describe("pseudonymisation des données structurées", () => {
  it("ne prend pas une date ou un horodatage pour un téléphone", () => {
    const p = createPseudonymizer();
    const json = JSON.stringify({
      createdAt: "2026-12-17T14:30:05.000Z",
      visit: "2026-12-18 10:15",
      phone: "06 12 34 56 78",
    });
    const masked = p.apply(json);
    expect(masked).toContain("2026-12-17T14:30:05.000Z");
    expect(masked).toContain("2026-12-18 10:15");
    expect(masked).not.toContain("06 12 34 56 78");
  });
});

describe("porte unique des modèles", () => {
  it("refuse sans appeler le modèle une donnée interdite ou réservée au local", async () => {
    await expect(
      callModelChat(
        { purpose: "test", dataClass: "interdite" },
        { messages: [{ role: "user", content: "x" }] },
      ),
    ).rejects.toBeInstanceOf(ModelGatewayRefusal);
    await expect(
      callModelEmbedding(
        { purpose: "test", dataClass: "locale" },
        { input: "relevé bancaire" },
      ),
    ).rejects.toMatchObject({ reason: "reserve_au_local" });
    expect(chatMock).not.toHaveBeenCalled();
    expect(embeddingMock).not.toHaveBeenCalled();
  });

  it("pseudonymise ce qui part et rétablit les noms dans la réponse", async () => {
    chatMock.mockResolvedValue(chatResult("Relancer [personne 1] demain."));
    const result = await callModelChat(
      {
        purpose: "analyse vendeur",
        dataClass: "personnelle",
        knownValues: [{ kind: "personne", value: "Marie Dupont" }],
      },
      {
        messages: [
          { role: "system", content: "Tu analyses un dossier." },
          { role: "user", content: "Vendeuse : Marie Dupont, 06 12 34 56 78." },
        ],
      },
    );
    const sent = chatMock.mock.calls[0][0].messages;
    expect(sent[0].content).toBe("Tu analyses un dossier.");
    expect(sent[1].content).toBe(
      "Vendeuse : [personne 1], [téléphone masqué].",
    );
    expect(result.content).toBe("Relancer Marie Dupont demain.");
    expect(result.dataClass).toBe("personnelle");
    expect(result.pseudonymized).toBe(true);
  });

  it("laisse passer tel quel une donnée métier", async () => {
    chatMock.mockResolvedValue(chatResult("Bel appartement."));
    const result = await callModelChat(
      { purpose: "texte de vitrine", dataClass: "metier" },
      { messages: [{ role: "user", content: "3 pièces 89 m² à Nice" }] },
    );
    expect(chatMock.mock.calls[0][0].messages[0].content).toBe(
      "3 pièces 89 m² à Nice",
    );
    expect(result.pseudonymized).toBe(false);
  });

  it("rend le texte réellement envoyé pour l'index, afin de ne conserver que lui", async () => {
    embeddingMock.mockResolvedValue({
      model: "e",
      embedding: [0],
      embeddings: [[0]],
      tokens: 1,
      costMicros: 0,
    });
    const result = await callModelEmbedding(
      {
        purpose: "index",
        dataClass: "personnelle",
        knownValues: [{ kind: "personne", value: "Paul Martin" }],
      },
      { input: "Paul Martin cherche un 2 pièces, paul@example.com" },
    );
    expect(embeddingMock.mock.calls[0][0].input).toBe(
      "[personne 1] cherche un 2 pièces, [email masqué]",
    );
    expect(result.sentTexts).toEqual([
      "[personne 1] cherche un 2 pièces, [email masqué]",
    ]);
  });
});
