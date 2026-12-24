"use client";

import { useState, useTransition } from "react";
import type {
  CommercialSheetGenerationResult,
  CommercialSheetHistoryItem,
} from "@/services/fiche-commerciale/sheet-generation.service";
import {
  COMMERCIAL_ADVICE_MAX_LENGTH,
  adviceLength,
  normalizeCommercialAdvice,
} from "@/lib/fiche-commerciale/advice";

type PropertyCommercialPanelProps = {
  propertyId: string;
  canEdit: boolean;
  initialAdvice: string | null;
  initialUpdatedAt: string | null;
  initialUpdatedBy: string | null;
  initialHistory: CommercialSheetHistoryItem[];
};

type ApiResponse = {
  ok: boolean;
  message?: string;
  advice?: string | null;
  updatedAt?: string | null;
  updatedBy?: string | null;
};

const HISTORY_LIMIT = 5;

type Generated = Extract<CommercialSheetGenerationResult, { ok: true }>;

type Diagnostics = { errors: string[]; warnings: string[] };

const formatStamp = (iso: string | null, by: string | null) => {
  if (!iso) return null;
  const stamp = new Date(iso).toLocaleString("fr-FR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Europe/Paris",
  });
  return by ? `${stamp} · ${by}` : stamp;
};

const formatSize = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} Mo` : `${Math.round(bytes / 1024)} Ko`;

const DiagnosticList = ({ title, items, className }: { title: string; items: string[]; className: string }) =>
  items.length > 0 ? (
    <div className={className}>
      <p className="font-medium">{title}</p>
      <ul className="mt-1 list-disc space-y-1 pl-5">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  ) : null;

export function PropertyCommercialPanel({
  propertyId,
  canEdit,
  initialAdvice,
  initialUpdatedAt,
  initialUpdatedBy,
  initialHistory,
}: PropertyCommercialPanelProps) {
  const [advice, setAdvice] = useState(initialAdvice ?? "");
  const [saved, setSaved] = useState({
    advice: initialAdvice ?? "",
    updatedAt: initialUpdatedAt,
    updatedBy: initialUpdatedBy,
  });
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [isSaving, startSave] = useTransition();
  const [isSuggesting, startSuggest] = useTransition();
  const [diagnostics, setDiagnostics] = useState<Diagnostics | null>(null);
  const [isChecking, startCheck] = useTransition();
  const [history, setHistory] = useState(initialHistory);
  const [generated, setGenerated] = useState<Generated | null>(null);
  const [isGenerating, startGenerate] = useTransition();

  const normalized = normalizeCommercialAdvice(advice) ?? "";
  const length = adviceLength(normalized);
  const tooLong = length > COMMERCIAL_ADVICE_MAX_LENGTH;
  const isDirty = normalized !== saved.advice;
  const isBusy = isSaving || isSuggesting || isGenerating;
  const stamp = formatStamp(saved.updatedAt, saved.updatedBy);

  const call = async (path: string, init: RequestInit, fallback: string) => {
    setError(null);
    setMessage(null);
    try {
      const response = await fetch(`/api/admin/properties/${propertyId}/fiche-commerciale${path}`, init);
      const payload = (await response.json()) as ApiResponse;
      if (response.ok && payload.ok) return payload;
      setError(payload.message ?? fallback);
    } catch {
      setError(fallback);
    }
    return null;
  };

  const save = () =>
    startSave(async () => {
      const payload = await call(
        "",
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ advice }),
        },
        "Enregistrement impossible."
      );
      if (!payload) return;
      setAdvice(payload.advice ?? "");
      setSaved({
        advice: payload.advice ?? "",
        updatedAt: payload.updatedAt ?? null,
        updatedBy: payload.updatedBy ?? null,
      });
      setDiagnostics(null);
      setMessage("Avis du conseiller enregistré.");
    });

  const suggest = () => {
    if (normalized && !window.confirm("Remplacer le texte actuel par une suggestion ?")) return;
    startSuggest(async () => {
      const payload = await call("/suggest", { method: "POST" }, "Suggestion impossible.");
      if (!payload?.advice) return;
      setAdvice(payload.advice);
      setMessage("Suggestion à relire et à ajuster avant d'enregistrer.");
    });
  };

  const previewUrl = `/api/admin/properties/${propertyId}/fiche-commerciale/preview`;
  const check = () => {
    setError(null);
    setMessage(null);
    setDiagnostics(null);
    setGenerated(null);
    startCheck(async () => {
      try {
        const response = await fetch(`${previewUrl}?diag=1`, { cache: "no-store" });
        const payload = (await response.json()) as Partial<Diagnostics> & { message?: string };
        if (!response.ok || !payload.errors) {
          setError(payload.message ?? "Vérification impossible.");
          return;
        }
        setDiagnostics({ errors: payload.errors, warnings: payload.warnings ?? [] });
      } catch {
        setError("Vérification impossible.");
      }
    });
  };
  const generate = () => {
    setError(null);
    setMessage(null);
    setDiagnostics(null);
    setGenerated(null);
    startGenerate(async () => {
      try {
        const response = await fetch(`/api/admin/properties/${propertyId}/fiche-commerciale/generate`, { method: "POST" });
        const payload = (await response.json()) as CommercialSheetGenerationResult & { message?: string };
        if (payload.ok) {
          setGenerated(payload);
          setHistory((items) => [payload.sheet, ...items].slice(0, HISTORY_LIMIT));
          return;
        }
        if (payload.errors) setDiagnostics({ errors: payload.errors, warnings: payload.warnings ?? [] });
        setError(payload.message ?? "Génération impossible.");
      } catch {
        setError("Génération impossible. Réessayez dans un instant.");
      }
    });
  };
  const isBlocked = (diagnostics?.errors.length ?? 0) > 0;

  return (
    <section className="space-y-4 rounded-3xl border border-[rgba(20,20,70,0.16)] bg-white/70 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-navy">Fiche commerciale</h2>
          <p className="text-sm text-navy/70">
            L&apos;avis du conseiller sera imprimé sur la fiche A4 remise aux acquéreurs. Sans texte,
            l&apos;encart n&apos;apparaît pas. Jamais écrasé par SweepBright.
          </p>
        </div>
        {canEdit ? (
          <button
            type="button"
            onClick={suggest}
            disabled={isBusy}
            className="rounded-full border border-navy/30 px-4 py-2 text-sm font-medium text-navy transition hover:bg-navy/5 disabled:opacity-50"
          >
            {isSuggesting ? "Suggestion en cours…" : "Suggérer"}
          </button>
        ) : null}
      </div>

      <div>
        <label
          htmlFor="commercial-advice"
          className="text-xs font-medium uppercase tracking-wide text-navy/60"
        >
          Avis du conseiller
        </label>
        <textarea
          id="commercial-advice"
          className={`mt-1 w-full rounded border px-3 py-2 text-sm ${tooLong ? "border-red-500 bg-red-50" : ""}`}
          rows={4}
          value={advice}
          placeholder="Ce qui distingue ce bien, et à quel projet il convient."
          aria-describedby="commercial-advice-count"
          onChange={(event) => setAdvice(event.target.value)}
          disabled={!canEdit || isBusy}
        />
        <p
          id="commercial-advice-count"
          className={`text-right text-xs tabular-nums ${tooLong ? "font-semibold text-red-600" : "text-navy/50"}`}
        >
          {length}/{COMMERCIAL_ADVICE_MAX_LENGTH}
          {tooLong ? ` · ${length - COMMERCIAL_ADVICE_MAX_LENGTH} à retirer` : ""}
        </p>
      </div>

      {error ? <p className="text-sm text-red-600" role="alert">{error}</p> : null}
      {message ? <p className="text-sm text-emerald-700" role="status">{message}</p> : null}

      <div className="flex flex-wrap items-center gap-3">
        {canEdit ? (
          <button
            type="button"
            onClick={save}
            disabled={!isDirty || tooLong || isBusy}
            className="rounded-full bg-navy px-5 py-2 text-sm font-medium text-sand transition disabled:opacity-50"
          >
            {isSaving ? "Enregistrement…" : "Enregistrer l'avis"}
          </button>
        ) : null}
        {stamp ? <span className="text-xs text-navy/60">Dernière modification : {stamp}</span> : null}
      </div>

      <div className="space-y-3 border-t border-[rgba(20,20,70,0.12)] pt-4">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={check}
            disabled={isChecking || isDirty || isBusy}
            className="rounded-full border border-navy/30 px-4 py-2 text-sm font-medium text-navy transition hover:bg-navy/5 disabled:opacity-50"
          >
            {isChecking ? "Vérification…" : "Vérifier les données de la fiche"}
          </button>
          {diagnostics && !isDirty ? (
            <a
              href={isBlocked ? `${previewUrl}?force=1` : previewUrl}
              target="_blank"
              rel="noreferrer"
              className="rounded-full border border-navy/30 px-4 py-2 text-sm font-medium text-navy transition hover:bg-navy/5"
            >
              {isBlocked ? "Aperçu PDF (filigrané)" : "Aperçu PDF"}
            </a>
          ) : null}
          {canEdit ? (
            <button
              type="button"
              onClick={generate}
              disabled={isChecking || isDirty || isBusy}
              className="rounded-full bg-navy px-5 py-2 text-sm font-medium text-sand transition disabled:opacity-50"
            >
              {isGenerating ? "Génération en cours…" : "Générer la fiche commerciale"}
            </button>
          ) : null}
          {isDirty ? <span className="text-xs text-navy/60">Enregistrez d&apos;abord l&apos;avis.</span> : null}
        </div>
        <p className="text-xs text-navy/60">La fiche porte vos coordonnées : nom, mobile et e-mail de votre profil. Une fois générée, elle est archivée et vous est envoyée par e-mail.</p>
        {diagnostics ? (
          <div className="space-y-2 text-sm" role="status">
            {diagnostics.errors.length === 0 && diagnostics.warnings.length === 0 ? (
              <p className="text-emerald-700">Toutes les données nécessaires à la fiche sont présentes.</p>
            ) : null}
            <DiagnosticList title="Bloquant, à corriger dans SweepBright :" items={diagnostics.errors} className="text-red-700" />
            <DiagnosticList title="À vérifier :" items={diagnostics.warnings} className="text-amber-700" />
          </div>
        ) : null}
        {generated ? (
          <div className="space-y-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm" role="status">
            <p className="font-medium text-emerald-800">
              Fiche commerciale générée ({formatSize(generated.sheet.fileSize)}).{" "}
              {generated.email.sent
                ? `Envoyée à ${generated.email.to}${generated.email.attached ? " avec le PDF en pièce jointe" : " (lien seul, fichier trop lourd pour une pièce jointe)"}.`
                : `E-mail non envoyé à ${generated.email.to} : téléchargez la fiche ci-dessous.`}
            </p>
            {generated.sheet.downloadUrl ? (
              <a href={generated.sheet.downloadUrl} className="inline-block underline">
                Télécharger la fiche
              </a>
            ) : null}
            <DiagnosticList title="À vérifier :" items={generated.warnings} className="text-amber-700" />
          </div>
        ) : null}
        {history.length > 0 ? (
          <div className="space-y-1">
            <p className="text-xs font-medium uppercase tracking-wide text-navy/60">Dernières fiches générées</p>
            <ul className="divide-y divide-[rgba(20,20,70,0.08)] text-sm">
              {history.map((item) => (
                <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="text-navy">
                    {formatStamp(item.createdAt, item.contactName ?? item.generatedBy)}
                    {item.price ? ` · ${item.price}` : ""}
                    {item.emailError ? " · e-mail non envoyé" : ""}
                  </span>
                  {item.downloadUrl ? (
                    <a href={item.downloadUrl} className="underline">
                      Télécharger ({formatSize(item.fileSize)})
                    </a>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </section>
  );
}
