"use client";

import NextImage from "next/image";
import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { parseApiResponse } from "@/lib/http/parse-api-response";
import { buildTeamCardPath, normalizeCardSlug, slugifyFirstName } from "@/lib/team/card";
import { ADMIN_TEAM_TITLES, type AdminRole, type AdminTeamTitle } from "@/types/domain/admin";

type UserProfile = {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  fullName: string | null;
  role: AdminRole;
  isActive: boolean;
  title: AdminTeamTitle | null;
  phone: string | null;
  bio: string | null;
  avatarUrl: string | null;
  bookingUrl: string | null;
  showOnSite: boolean;
  cardSlug: string | null;
  whatsappPhone: string | null;
  cardEnabled: boolean;
};

const countWords = (value: string) =>
  value
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;

const roleLabel: Record<AdminRole, string> = {
  collaborateur: "Collaborateur",
  manager: "Chef d'équipe",
  administrateur: "Administrateur",
};

const isPortrait = (file: File) =>
  new Promise<boolean>((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      resolve(image.height > image.width);
      URL.revokeObjectURL(objectUrl);
    };
    image.onerror = () => {
      resolve(false);
      URL.revokeObjectURL(objectUrl);
    };
    image.src = objectUrl;
  });

export function UserProfileForm({ user, canManage }: { user: UserProfile; canManage: boolean }) {
  const router = useRouter();
  const [firstName, setFirstName] = useState(user.firstName ?? "");
  const [lastName, setLastName] = useState(user.lastName ?? "");
  const [title, setTitle] = useState<AdminTeamTitle | "">(user.title ?? "");
  const [phone, setPhone] = useState(user.phone ?? "");
  const [bio, setBio] = useState(user.bio ?? "");
  const [avatarUrl, setAvatarUrl] = useState(user.avatarUrl);
  const [bookingUrl, setBookingUrl] = useState(user.bookingUrl ?? "");
  const [showOnSite, setShowOnSite] = useState(user.showOnSite);
  const [cardSlug, setCardSlug] = useState(user.cardSlug ?? "");
  const [whatsappPhone, setWhatsappPhone] = useState(user.whatsappPhone ?? "");
  const [cardEnabled, setCardEnabled] = useState(user.cardEnabled);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [isUploading, startUploading] = useTransition();

  const words = useMemo(() => countWords(bio), [bio]);

  // Carte de visite : ce qui est en ligne correspond à la fiche enregistrée,
  // pas aux champs en cours de saisie.
  const savedSlug = normalizeCardSlug(user.cardSlug) ?? slugifyFirstName(user.firstName);
  const savedCardPath = savedSlug ? buildTeamCardPath(savedSlug) : null;
  const cardBlockers = [
    !user.isActive ? "compte désactivé" : null,
    !user.showOnSite ? "« Afficher sur le site » désactivé" : null,
    !user.cardEnabled ? "carte désactivée" : null,
    !savedSlug ? "prénom manquant" : null,
  ].filter((value): value is string => Boolean(value));
  const cardIsLive = cardBlockers.length === 0 && savedCardPath !== null;
  const previewSlug = normalizeCardSlug(cardSlug) ?? slugifyFirstName(firstName) ?? "prenom";

  const save = () => {
    setError(null);
    setResult(null);

    startTransition(async () => {
      try {
        const response = await fetch(`/api/admin/users/${user.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            firstName,
            lastName,
            title,
            phone,
            bio,
            bookingUrl,
            showOnSite,
            cardSlug,
            whatsappPhone,
            cardEnabled,
          }),
        });
        const parsed = await parseApiResponse(response);
        if (!parsed.ok) {
          setError(parsed.message ?? "Enregistrement impossible.");
          return;
        }

        setResult("Fiche utilisateur mise à jour.");
        router.refresh();
      } catch {
        setError("Enregistrement impossible.");
      }
    });
  };

  const uploadAvatar = async (file: File) => {
    setError(null);
    setResult(null);

    if (!(await isPortrait(file))) {
      setError("Le portrait doit être vertical.");
      return;
    }

    startUploading(async () => {
      try {
        const urlResponse = await fetch(`/api/admin/users/${user.id}/avatar/upload-url`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fileName: file.name,
            sizeBytes: file.size,
            mimeType: file.type,
          }),
        });
        const urlParsed = await parseApiResponse<{
          uploadUrl?: string;
          storagePath?: string;
        }>(urlResponse);
        const uploadUrl = urlParsed.data?.uploadUrl;
        const storagePath = urlParsed.data?.storagePath;
        if (!urlParsed.ok || !uploadUrl || !storagePath) {
          setError(urlParsed.message ?? "Upload impossible.");
          return;
        }

        const putResponse = await fetch(uploadUrl, {
          method: "PUT",
          headers: { "Content-Type": file.type },
          body: file,
        });
        if (!putResponse.ok) {
          setError(`Upload Supabase echoue (${putResponse.status}).`);
          return;
        }

        const registerResponse = await fetch(`/api/admin/users/${user.id}/avatar`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ kind: "file", storagePath }),
        });
        const registerParsed = await parseApiResponse<{ avatarUrl?: string }>(
          registerResponse
        );
        const avatarUrlNext = registerParsed.data?.avatarUrl;
        if (!registerParsed.ok || !avatarUrlNext) {
          setError(registerParsed.message ?? "Upload impossible.");
          return;
        }

        setAvatarUrl(avatarUrlNext);
        setResult("Photo mise à jour.");
        router.refresh();
      } catch {
        setError("Upload impossible.");
      }
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-sm text-navy/68">Utilisateur</p>
          <h2 className="text-2xl font-semibold text-navy">{user.fullName ?? user.email}</h2>
          <p className="mt-1 text-sm text-navy/72">
            {roleLabel[user.role]} · {user.isActive ? "Actif" : "Suspendu"}
          </p>
        </div>
        <Link href="/admin/users" className="rounded border px-4 py-2 text-sm text-navy">
          Retour à la liste
        </Link>
      </div>

      <section className="rounded-3xl border border-[rgba(20,20,70,0.16)] bg-white/70 p-6">
        <div className="grid gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
          <div className="space-y-3">
            <div className="relative aspect-[3/4] overflow-hidden rounded-3xl bg-sand">
              {avatarUrl ? (
                <NextImage
                  src={avatarUrl}
                  alt={user.fullName ?? user.email}
                  fill
                  sizes="240px"
                  className="object-cover"
                />
              ) : (
                <div className="flex h-full items-center justify-center text-sm text-navy/55">
                  Aucun portrait
                </div>
              )}
            </div>
            <label className="block text-sm text-navy">
              <span className="mb-2 block font-medium">Photo portrait</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="block w-full text-sm"
                disabled={!canManage || isUploading}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) {
                    void uploadAvatar(file);
                  }
                  event.currentTarget.value = "";
                }}
              />
            </label>
            <p className="text-xs text-navy/60">Format portrait recommandé. PNG, JPG ou WebP, 5 Mo max.</p>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="flex items-start justify-between gap-4 rounded-2xl border border-[rgba(20,20,70,0.16)] bg-sand/50 px-4 py-3 md:col-span-2">
              <div>
                <span className="block text-sm font-medium text-navy">Afficher sur le site</span>
                <span className="mt-1 block text-xs text-navy/60">
                  S&apos;il est désactivé, ce collaborateur conserve son adresse et son accès à l&apos;admin,
                  mais n&apos;apparaît pas dans la section équipe du site public.
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={showOnSite}
                aria-label="Afficher sur le site"
                disabled={!canManage || isPending}
                onClick={() => setShowOnSite((value) => !value)}
                className={`relative inline-flex h-6 w-11 flex-none items-center rounded-full transition disabled:opacity-60 ${
                  showOnSite ? "bg-navy" : "bg-navy/25"
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                    showOnSite ? "translate-x-[22px]" : "translate-x-0.5"
                  }`}
                />
              </button>
            </div>
            <label className="text-sm text-navy">
              <span className="mb-2 block font-medium">Prénom</span>
              <input
                className="w-full rounded border px-3 py-2"
                value={firstName}
                disabled={!canManage || isPending}
                onChange={(event) => setFirstName(event.target.value)}
              />
            </label>
            <label className="text-sm text-navy">
              <span className="mb-2 block font-medium">Nom</span>
              <input
                className="w-full rounded border px-3 py-2"
                value={lastName}
                disabled={!canManage || isPending}
                onChange={(event) => setLastName(event.target.value)}
              />
            </label>
            <label className="text-sm text-navy">
              <span className="mb-2 block font-medium">Titre</span>
              <select
                className="w-full rounded border px-3 py-2"
                value={title}
                disabled={!canManage || isPending}
                onChange={(event) => setTitle(event.target.value as AdminTeamTitle | "")}
              >
                <option value="">Choisir un titre</option>
                {ADMIN_TEAM_TITLES.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm text-navy">
              <span className="mb-2 block font-medium">Téléphone</span>
              <input
                className="w-full rounded border px-3 py-2"
                placeholder="Ex. 06 00 00 00 00"
                value={phone}
                disabled={!canManage || isPending}
                onChange={(event) => setPhone(event.target.value)}
              />
            </label>
            <label className="text-sm text-navy">
              <span className="mb-2 block font-medium">Lien Google de prise de rendez-vous</span>
              <input
                className="w-full rounded border px-3 py-2"
                placeholder="https://calendar.google.com/..."
                value={bookingUrl}
                disabled={!canManage || isPending}
                onChange={(event) => setBookingUrl(event.target.value)}
              />
              <span className="mt-2 block text-xs text-navy/60">
                Collez ici le lien Google Agenda ou Google Appointment Schedule du conseiller. Quand il est
                renseigné, le client peut reserver directement un rendez-vous physique ou visio depuis son espace.
              </span>
              {bookingUrl.trim() ? (
                <a
                  href={bookingUrl.trim()}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-2 inline-block text-xs underline text-navy"
                >
                  Ouvrir le lien configuré
                </a>
              ) : null}
            </label>
            <label className="text-sm text-navy md:col-span-2">
              <span className="mb-2 block font-medium">Email affiché</span>
              <input className="w-full rounded border px-3 py-2 bg-[#f8f5f1]" value={user.email} disabled />
            </label>
            <label className="text-sm text-navy md:col-span-2">
              <span className="mb-2 block font-medium">Présentation</span>
              <textarea
                className="min-h-40 w-full rounded border px-3 py-2"
                placeholder="Présentation publique de l'utilisateur"
                value={bio}
                disabled={!canManage || isPending}
                onChange={(event) => setBio(event.target.value)}
              />
              <span className={`mt-2 block text-xs ${words > 250 ? "text-red-700" : "text-navy/60"}`}>
                {words}/250 mots
              </span>
            </label>
          </div>
        </div>

      </section>

      <section className="rounded-2xl border border-[rgba(20,20,70,0.16)] bg-white p-6">
        <h2 className="text-lg font-semibold text-navy">Carte de visite virtuelle</h2>
        <p className="mt-1 text-sm text-navy/70">
          Page publique ouverte par le badge NFC, le QR code ou NameDrop :{" "}
          <span className="font-mono text-xs">sillage-immo.com{buildTeamCardPath(previewSlug)}</span>. Elle reprend le
          portrait, le titre, le téléphone et l&apos;e-mail ci-dessus ; les mentions légales viennent de l&apos;agence.
        </p>

        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <div className="flex items-start justify-between gap-4 rounded-2xl border border-[rgba(20,20,70,0.16)] bg-sand/50 px-4 py-3 md:col-span-2">
            <div>
              <span className="block text-sm font-medium text-navy">Carte active</span>
              <span className="mt-1 block text-xs text-navy/60">
                Désactivée, l&apos;adresse de la carte renvoie vers la page agence (un badge déjà distribué ne tombe
                jamais sur une erreur).
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={cardEnabled}
              aria-label="Carte active"
              disabled={!canManage || isPending}
              onClick={() => setCardEnabled((value) => !value)}
              className={`relative inline-flex h-6 w-11 flex-none items-center rounded-full transition disabled:opacity-60 ${
                cardEnabled ? "bg-navy" : "bg-navy/25"
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                  cardEnabled ? "translate-x-[22px]" : "translate-x-0.5"
                }`}
              />
            </button>
          </div>
          <label className="text-sm text-navy">
            <span className="mb-2 block font-medium">Adresse de la carte</span>
            <div className="flex items-center rounded border focus-within:ring-1 focus-within:ring-navy">
              <span className="px-3 text-xs text-navy/50">/equipe/</span>
              <input
                className="w-full rounded-r px-2 py-2 outline-none"
                placeholder={slugifyFirstName(firstName) ?? "prenom"}
                value={cardSlug}
                disabled={!canManage || isPending}
                onChange={(event) => setCardSlug(event.target.value)}
              />
            </div>
            <span className="mt-2 block text-xs text-navy/60">
              Vide : le prénom, sans accent. À renseigner seulement en cas d&apos;homonyme (ex. julien-d).
            </span>
          </label>
          <label className="text-sm text-navy">
            <span className="mb-2 block font-medium">Numéro WhatsApp (si différent du téléphone)</span>
            <input
              className="w-full rounded border px-3 py-2"
              placeholder="Ex. 06 00 00 00 00"
              value={whatsappPhone}
              disabled={!canManage || isPending}
              onChange={(event) => setWhatsappPhone(event.target.value)}
            />
            <span className="mt-2 block text-xs text-navy/60">
              Vide : le bouton WhatsApp utilise le téléphone de la fiche.
            </span>
          </label>
        </div>

        <div className="mt-5 rounded-2xl bg-sand/50 px-4 py-4 text-sm text-navy">
          {cardIsLive && savedCardPath ? (
            <>
              <p>
                Carte en ligne :{" "}
                <a href={savedCardPath} target="_blank" rel="noreferrer" className="font-medium underline">
                  sillage-immo.com{savedCardPath}
                </a>
              </p>
              <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-xs">
                <li>
                  <a href={`${savedCardPath}/qr.png`} target="_blank" rel="noreferrer" className="underline">
                    QR code (PNG, à imprimer ou partager)
                  </a>
                </li>
                <li>
                  <a href={`${savedCardPath}/qr.svg`} target="_blank" rel="noreferrer" className="underline">
                    QR code vectoriel (SVG, imprimeur)
                  </a>
                </li>
                <li>
                  <a href={`${savedCardPath}/qr-ecran.png`} target="_blank" rel="noreferrer" className="underline">
                    Fond d&apos;écran de verrouillage avec QR
                  </a>
                </li>
                <li>
                  <a href={`${savedCardPath}/contact.vcf`} className="underline">
                    Fiche contact (.vcf)
                  </a>
                </li>
              </ul>
              <p className="mt-3 text-xs text-navy/60">
                Les modifications ci-dessus sont visibles sur la carte après enregistrement (quelques minutes de cache au plus).
              </p>
            </>
          ) : (
            <p>
              Carte hors ligne ({cardBlockers.join(", ")}) : l&apos;adresse renvoie vers la page agence.
            </p>
          )}
        </div>
      </section>

      {canManage ? (
        <div className="flex justify-end">
          <button
            type="button"
            className="sillage-btn rounded px-4 py-2 text-sm disabled:opacity-60"
            disabled={isPending || isUploading || words > 250}
            onClick={save}
          >
            {isPending ? "Enregistrement..." : "Enregistrer la fiche"}
          </button>
        </div>
      ) : null}

      {result ? <p className="text-sm text-green-700">{result}</p> : null}
      {error ? <p className="text-sm text-red-700">{error}</p> : null}
    </div>
  );
}
