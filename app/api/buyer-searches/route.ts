import { NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit, extractClientIp } from "@/lib/rate-limit/in-memory";
import { isClientPortalDirectAccessEnabled } from "@/lib/client-space/direct-access";
import {
  buyerSearchCriteriaSchema,
  toBuyerSignupCriteria,
} from "@/lib/buyers/buyer-search-payload";
import { sendClientPortalMagicLink } from "@/services/clients/client-portal-magic-link.service";
import { findSheetAdvisor } from "@/services/fiche-commerciale/advisor.service";
import { createBuyerSearchSignup } from "@/services/buyers/buyer-signup.service";

const payloadSchema = z.object({
  firstName: z.string().trim().min(1).max(120),
  lastName: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(240),
  phone: z.string().trim().max(60).optional().nullable(),
  rgpdAccepted: z.literal(true),
  sourceUrl: z.string().trim().max(2048).optional().nullable(),
  /** Slug de carte du conseiller (QR d'une fiche commerciale). */
  advisor: z.string().max(120).optional().nullable(),
  initialFilters: z.record(z.string(), z.unknown()).optional(),
  criteria: buyerSearchCriteriaSchema,
});

const RATE_LIMIT = 6;
const RATE_WINDOW_MS = 10 * 60 * 1000;

export const POST = async (request: Request) => {
  const requestUrl = new URL(request.url);
  const ip = extractClientIp(request.headers);

  const rate = checkRateLimit({
    key: `buyer-searches:${ip}`,
    limit: RATE_LIMIT,
    windowMs: RATE_WINDOW_MS,
  });
  if (!rate.ok) {
    return NextResponse.json(
      {
        ok: false,
        code: "rate_limited",
        message: "Trop de tentatives. Merci de reessayer dans quelques minutes.",
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(Math.max(1, Math.ceil((rate.resetAt - Date.now()) / 1000))),
        },
      }
    );
  }

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, code: "invalid_json", message: "Corps JSON invalide." },
      { status: 400 }
    );
  }

  const parsed = payloadSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        code: "invalid_payload",
        message: "Donnees de recherche invalides.",
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      },
      { status: 422 }
    );
  }

  const input = parsed.data;

  try {
    // Un conseiller inconnu n'empêche pas la demande ; un lead déjà suivi garde le sien.
    const advisor = await findSheetAdvisor(input.advisor);
    const signup = await createBuyerSearchSignup({
      firstName: input.firstName,
      lastName: input.lastName,
      email: input.email,
      phone: input.phone ?? null,
      rgpdAcceptedAt: new Date().toISOString(),
      sourceUrl: input.sourceUrl ?? null,
      initialFilters: input.initialFilters,
      assignedAdminProfileId: advisor?.id ?? null,
      assignee: advisor ? { source: "fiche_commerciale", email: advisor.email, name: advisor.fullName } : null,
      criteria: toBuyerSignupCriteria(input.criteria),
    });

    const email = input.email.trim().toLowerCase();
    const nextPath = `/espace-client/recherches/${signup.clientProjectId}`;

    try {
      const sent = await sendClientPortalMagicLink({
        email,
        nextPath,
        inviteToken: signup.invitationToken,
        origin: requestUrl.origin,
        baseUrlOverride: isClientPortalDirectAccessEnabled(requestUrl.host)
          ? requestUrl.origin
          : undefined,
      });

      if (!sent.ok) {
        return NextResponse.json(
          {
            ok: true,
            code: "signup_created_email_failed",
            message:
              "Recherche enregistree mais l'envoi de l'email de verification a echoue. Vous pouvez redemander un lien depuis /espace-client/login.",
            data: {
              clientProjectId: signup.clientProjectId,
              buyerSearchProfileId: signup.buyerSearchProfileId,
              emailFailureCode: sent.code,
            },
          },
          { status: 201 }
        );
      }
    } catch (error) {
      console.error(
        "[buyer-searches] verification email failed:",
        error instanceof Error ? error.message : error
      );
      return NextResponse.json(
        {
          ok: true,
          code: "signup_created_email_failed",
          message:
            "Recherche enregistree mais l'envoi de l'email de verification a echoue. Vous pouvez redemander un lien depuis /espace-client/login.",
          data: {
            clientProjectId: signup.clientProjectId,
            buyerSearchProfileId: signup.buyerSearchProfileId,
          },
        },
        { status: 201 }
      );
    }

    return NextResponse.json(
      {
        ok: true,
        data: {
          clientProjectId: signup.clientProjectId,
          buyerSearchProfileId: signup.buyerSearchProfileId,
          email,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error(
      "[buyer-searches] signup failed:",
      error instanceof Error ? error.message : error
    );
    return NextResponse.json(
      {
        ok: false,
        code: "signup_failed",
        message: "Impossible d'enregistrer la recherche. Merci de reessayer.",
      },
      { status: 500 }
    );
  }
};
