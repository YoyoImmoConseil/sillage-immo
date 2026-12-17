import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Porte unique des modèles (lot 0B, chantier G).
//
// Tout appel à un modèle doit passer par lib/ai/model-gateway.ts, qui applique
// la classification des données et la pseudonymisation. Les appels directs qui
// existaient avant la porte sont listés dans security/model-call-allowlist.json
// et seront migrés un par un :
//   - un fichier absent de la liste qui appelle un modèle en direct fait échouer le test ;
//   - un fichier de la liste qui n'appelle plus en direct doit en être retiré.
// La liste ne peut donc que raccourcir.

const ROOT = path.resolve(__dirname, "../..");
const SCANNED_DIRS = ["app", "lib", "services", "types", "scripts"];
const EXTENSIONS = new Set([".ts", ".tsx", ".js", ".mjs"]);
const IGNORED_DIRS = new Set(["node_modules", ".next", "__tests__"]);
const DIRECT_CALL_PATTERNS = [
  /\bcallOpenAi(?:Chat|Embedding)\s*\(/,
  /api\.openai\.com/,
  /api\.anthropic\.com/,
  /process\.env\.(?:OPENAI|ANTHROPIC)_API_KEY/,
];
// Le client du fournisseur, la porte elle-même et la lecture des variables d'environnement.
const DEFINITION_FILES = new Set(["lib/ai/openai.ts", "lib/ai/model-gateway.ts", "lib/env/server.ts"]);

const walk = (dir: string, out: string[]) => {
  for (const entry of readdirSync(dir)) {
    if (IGNORED_DIRS.has(entry)) continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (EXTENSIONS.has(path.extname(entry))) out.push(full);
  }
};

const findDirectCallers = (): string[] => {
  const files: string[] = [];
  for (const dir of SCANNED_DIRS) {
    const full = path.join(ROOT, dir);
    try {
      walk(full, files);
    } catch {
      // dossier absent : rien à scanner
    }
  }
  return files
    .map((file) => path.relative(ROOT, file).split(path.sep).join("/"))
    .filter((file) => !DEFINITION_FILES.has(file))
    .filter((file) => {
      const source = readFileSync(path.join(ROOT, file), "utf8");
      return DIRECT_CALL_PATTERNS.some((pattern) => pattern.test(source));
    })
    .sort();
};

const allowlist: string[] = JSON.parse(
  readFileSync(path.join(ROOT, "security/model-call-allowlist.json"), "utf8")
).files;

describe("porte unique des modèles", () => {
  const callers = findDirectCallers();

  it("aucun nouveau fichier n'appelle un modèle sans passer par la porte", () => {
    const unexpected = callers.filter((file) => !allowlist.includes(file));
    expect(
      unexpected,
      "Ces fichiers appellent un modèle en direct. Passez par lib/ai/model-gateway.ts (callModelChat, callModelEmbedding)."
    ).toEqual([]);
  });

  it("la liste ne garde aucun fichier déjà migré", () => {
    const stale = allowlist.filter((file) => !callers.includes(file));
    expect(stale, "Ces fichiers n'appellent plus de modèle en direct : retirez-les de la liste.").toEqual([]);
  });

  it("la liste est triée et sans doublon", () => {
    expect(allowlist).toEqual([...new Set(allowlist)].sort());
  });
});
