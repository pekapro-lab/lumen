import { APIError, createAuthMiddleware } from "better-auth/api";

const DENIED = "Este estudio es privado. Esa cuenta no tiene acceso.";

/** Emails allowed to sign up or sign in, lowercased. Empty list = nobody. */
export function allowedEmails(): string[] {
  const raw = process.env["ALLOWED_EMAILS"] ?? "";
  return raw
    .split(",")
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);
}

export function isAllowedEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const list = allowedEmails();
  if (list.length === 0) return false;
  return list.includes(email.trim().toLowerCase());
}

function rejectIfListedEmailDenied(email: unknown): void {
  if (typeof email !== "string" || !email.trim()) return;
  if (!isAllowedEmail(email)) {
    throw new APIError("FORBIDDEN", { message: DENIED });
  }
}

/**
 * Better Auth plugin: only emails in ALLOWED_EMAILS may create an account
 * (or hit email sign-in/sign-up). Enforced server-side; an empty or missing
 * list rejects every new registration.
 */
export function closedRegistration() {
  return {
    id: "lumen-closed-registration",
    hooks: {
      before: [
        {
          matcher: (ctx: { path?: string }) => {
            const path = ctx.path ?? "";
            return (
              path.includes("sign-up") ||
              path.includes("sign-in") ||
              path.includes("oauth2") ||
              path.includes("callback")
            );
          },
          handler: createAuthMiddleware(async (ctx) => {
            const body = ctx.body as { email?: unknown; user?: { email?: unknown } } | undefined;
            rejectIfListedEmailDenied(body?.email);
            rejectIfListedEmailDenied(body?.user?.email);
          }),
        },
      ],
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user: { email?: string | null }) => {
            if (!isAllowedEmail(user.email)) {
              throw new APIError("FORBIDDEN", { message: DENIED });
            }
          },
        },
      },
    },
  };
}
