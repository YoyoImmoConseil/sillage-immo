"use client";

import { useEffect, useRef } from "react";

/**
 * Formulaire qui s'envoie tout seul à l'ouverture de la page : la personne
 * arrive sur Google sans clic de plus, et le bouton reste là si le
 * navigateur bloque l'envoi automatique. Un robot de messagerie qui ne fait
 * que charger la page n'envoie pas le formulaire : son passage n'est pas
 * compté comme un clic.
 */
export function AutoSubmitForm({ action, preview, label }: { action: string; preview: boolean; label: string }) {
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    formRef.current?.requestSubmit();
  }, []);
  return (
    <form ref={formRef} method="post" action={action}>
      {preview ? <input type="hidden" name="apercu" value="1" /> : null}
      <button
        type="submit"
        className="inline-flex min-h-11 items-center justify-center rounded-full bg-sand px-5 text-sm font-semibold text-navy transition hover:bg-sand/90"
        data-track-cta="review_open_google"
        data-track-location="avis-google"
      >
        {label}
      </button>
    </form>
  );
}
