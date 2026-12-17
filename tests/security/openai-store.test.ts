import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Tout appel à Chat Completions (ou Responses) doit porter `store: false` :
// OpenAI ne garde alors pas la conversation pour consultation, évaluation ou
// distillation, quel que soit le réglage du compte. L'endpoint des index
// (embeddings) ne conserve aucun état applicatif et n'a pas ce paramètre.

const ROOT = path.resolve(__dirname, "../..");
const CHAT_CALLERS = ["lib/ai/openai.ts", "services/admin/copilot-orchestrator.service.ts"];

describe("conservation côté OpenAI", () => {
  it.each(CHAT_CALLERS)("%s envoie store: false", (file) => {
    const source = readFileSync(path.join(ROOT, file), "utf8");
    const chatCalls = source.match(/chat\/completions|\/v1\/responses/g) ?? [];
    const storeFalse = source.match(/\bstore:\s*false\b/g) ?? [];
    expect(chatCalls.length).toBeGreaterThan(0);
    expect(storeFalse.length).toBeGreaterThanOrEqual(1);
    expect(source).not.toMatch(/\bstore:\s*true\b/);
  });

  it("aucun autre fichier n'appelle directement l'API de conversation", () => {
    const allowlist: string[] = JSON.parse(
      readFileSync(path.join(ROOT, "security/model-call-allowlist.json"), "utf8")
    ).files;
    const direct = allowlist.filter((file) =>
      /api\.openai\.com/.test(readFileSync(path.join(ROOT, file), "utf8"))
    );
    expect(direct).toEqual(["services/admin/copilot-orchestrator.service.ts"]);
  });
});
