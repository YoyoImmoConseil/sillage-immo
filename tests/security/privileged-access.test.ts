import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Gel des accès maîtres à la base (lot 0B, chantier A).
//
// `supabaseAdmin` contourne toute la protection par ligne de Supabase. Tant que
// les règles d'autorisation ne vivent pas dans les services, chaque nouveau
// fichier qui l'importe est une porte de plus à surveiller. Ce test fige la
// liste des fichiers autorisés (security/privileged-access-allowlist.json) :
//   - un fichier absent de la liste qui importe l'accès maître fait échouer le test ;
//   - un fichier de la liste qui ne l'importe plus doit en être retiré.
// La liste ne peut donc que raccourcir, au fil de la migration par domaine.

const ROOT = path.resolve(__dirname, "../..");
const SCANNED_DIRS = ["app", "lib", "services", "types", "scripts"];
const EXTENSIONS = new Set([".ts", ".tsx", ".js", ".mjs"]);
const IGNORED_DIRS = new Set(["node_modules", ".next", "__tests__"]);
const PRIVILEGED_PATTERNS = [
  /from\s+["']@\/lib\/supabase\/admin["']/,
  /from\s+["'](?:\.\.?\/)+(?:lib\/)?supabase\/admin["']/,
  /SUPABASE_SERVICE_ROLE_KEY/,
];
// Le client lui-même et la lecture de la variable d'environnement.
const DEFINITION_FILES = new Set(["lib/supabase/admin.ts", "lib/env/server.ts"]);

const walk = (dir: string, out: string[]) => {
  for (const entry of readdirSync(dir)) {
    if (IGNORED_DIRS.has(entry)) continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (EXTENSIONS.has(path.extname(entry))) out.push(full);
  }
};

const findPrivilegedFiles = (): string[] => {
  const files: string[] = [];
  for (const dir of SCANNED_DIRS) {
    const full = path.join(ROOT, dir);
    try {
      walk(full, files);
    } catch {
      // dossier absent : rien à analyser
    }
  }
  return files
    .filter((file) => {
      const source = readFileSync(file, "utf8");
      return PRIVILEGED_PATTERNS.some((pattern) => pattern.test(source));
    })
    .map((file) => path.relative(ROOT, file).split(path.sep).join("/"))
    .filter((file) => !DEFINITION_FILES.has(file))
    .sort();
};

const allowlist: string[] = JSON.parse(
  readFileSync(path.join(ROOT, "security/privileged-access-allowlist.json"), "utf8")
).files;

describe("accès maître à la base", () => {
  const actual = findPrivilegedFiles();

  it("n'est importé par aucun fichier hors de la liste autorisée", () => {
    const unexpected = actual.filter((file) => !allowlist.includes(file));
    expect(
      unexpected,
      "Nouvel accès maître à la base. Passez par un service métier qui vérifie les droits, " +
        "ou justifiez l'ajout dans security/privileged-access-allowlist.json."
    ).toEqual([]);
  });

  it("la liste autorisée ne contient que des fichiers qui l'utilisent encore", () => {
    const stale = allowlist.filter((file) => !actual.includes(file));
    expect(
      stale,
      "Ces fichiers n'utilisent plus l'accès maître : retirez-les de la liste autorisée."
    ).toEqual([]);
  });

  it("la liste autorisée est triée et sans doublon", () => {
    expect(allowlist).toEqual([...new Set(allowlist)].sort());
  });
});
