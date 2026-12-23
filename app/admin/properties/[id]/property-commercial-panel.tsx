"use client";

import { useState, useTransition } from "react";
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
};

type ApiResponse = {
  ok: boolean;
  message?: string;
  advice?: string | null;
  updatedAt?: string | null;
  updatedBy?: string | null;
};

const formatStamp = (iso: string | null, by: string | null) => {
  if (!iso) return null;
  const stamp = new Date(iso).toLocaleString("fr-FR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Europe/Paris",
  });
  return by ? `${stamp} · ${by}` : stamp;
};

export function PropertyCommercialPanel({
  propertyId,
  canEdit,
  initialAdvice,
  initialUpdatedAt,
  initialUpdatedBy,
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

  const normalized = normalizeCommercialAdvice(advice) ?? "";
  const length = adviceLength(normalized);
  const tooLong = length > COMMERCIAL_ADVICE_MAX_LENGTH;
  const isDirty = normalized !== saved.advice;
  const isBusy = isSaving || isSuggesting;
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
    </section>
  );
}
