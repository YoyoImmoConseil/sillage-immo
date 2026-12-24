import type { NextConfig } from "next";

const supabaseHostname = (() => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url) return null;

  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
})();

const nextConfig: NextConfig = {
  // react-pdf (fiche vitrine) doit rester un module Node natif, non bundlé.
  // fontkit : mesure de texte avec les polices de l'affiche (même paquet que
  // celui qu'utilise react-pdf), chargé depuis node_modules comme lui.
  serverExternalPackages: ["@react-pdf/renderer", "fontkit"],
  // Polices et logo lus sur le disque à la génération du PDF : à embarquer
  // dans la fonction Vercel qui les utilise.
  outputFileTracingIncludes: {
    "/api/admin/properties/[id]/vitrine/preview": ["./assets/vitrine/**/*"],
    "/api/admin/properties/[id]/vitrine/generate": ["./assets/vitrine/**/*"],
    "/api/admin/properties/[id]/fiche-commerciale/preview": ["./assets/vitrine/**/*"],
    "/api/admin/properties/[id]/fiche-commerciale/generate": ["./assets/vitrine/**/*"],
    // Cartes de visite : polices et logo des images générées (fond d'écran QR, aperçu de lien).
    "/equipe/[slug]/qr-ecran.png": ["./assets/vitrine/fonts/Montserrat-*.ttf", "./assets/vitrine/logo-sillage-sand.png"],
    "/equipe/[slug]/opengraph-image": ["./assets/vitrine/fonts/Montserrat-*.ttf", "./assets/vitrine/logo-sillage-sand.png"],
  },
  images: {
    remotePatterns: [
      ...(supabaseHostname
        ? [
            {
              protocol: "https" as const,
              hostname: supabaseHostname,
              pathname: "/storage/v1/object/public/**",
            },
          ]
        : []),
      // SweepBright CDN + services de media (les URLs exactes varient selon
      // l'environnement ; on autorise les sous-domaines connus).
      { protocol: "https" as const, hostname: "website.sweepbright.com" },
      { protocol: "https" as const, hostname: "**.sweepbright.com" },
      { protocol: "https" as const, hostname: "**.sweepbright.app" },
      { protocol: "https" as const, hostname: "**.amazonaws.com" },
    ],
  },
};

export default nextConfig;
