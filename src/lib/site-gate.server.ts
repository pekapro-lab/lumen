import { createHmac, timingSafeEqual } from "node:crypto";

export const SITE_GATE_COOKIE = "lumen_site";
export const SITE_GATE_PATH = "/acceso";
export const SITE_GATE_LOGOUT_PATH = "/acceso/salir";
const COOKIE_MAX_AGE = 60 * 60 * 24 * 30;
const HMAC_PURPOSE = "lumen-site-gate.v1";

export type GateMode = "open" | "required" | "misconfigured";

export function sitePassword(): string | undefined {
  const v = process.env["SITE_PASSWORD"]?.trim();
  return v || undefined;
}

export function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

/** Dev without a password stays open. Production without a password is closed. */
export function gateMode(): GateMode {
  if (sitePassword()) return "required";
  return isProduction() ? "misconfigured" : "open";
}

function sha256(value: string, key: string): Buffer {
  return createHmac("sha256", key).update(value).digest();
}

/** Constant-time password compare (hashes first so length does not leak). */
export function passwordMatches(input: string, expected: string): boolean {
  const a = sha256(input, "lumen-site-gate-compare");
  const b = sha256(expected, "lumen-site-gate-compare");
  return timingSafeEqual(a, b);
}

export function gateCookieValue(password: string): string {
  return `v1.${createHmac("sha256", password).update(HMAC_PURPOSE).digest("base64url")}`;
}

export function isValidGateToken(token: string | undefined, password: string): boolean {
  if (!token) return false;
  const expected = gateCookieValue(password);
  const left = Buffer.from(token);
  const right = Buffer.from(expected);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function readCookie(header: string | null, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    if (trimmed.slice(0, eq) !== name) continue;
    return decodeURIComponent(trimmed.slice(eq + 1));
  }
  return undefined;
}

export function hasValidGateCookie(request: Request): boolean {
  const password = sitePassword();
  if (!password) return false;
  const token = readCookie(request.headers.get("cookie"), SITE_GATE_COOKIE);
  return isValidGateToken(token, password);
}

function isSecureRequest(request: Request): boolean {
  if (request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() === "https") {
    return true;
  }
  try {
    return new URL(request.url).protocol === "https:";
  } catch {
    return false;
  }
}

export function serializeGateCookie(password: string, request: Request, clear = false): string {
  const parts = [
    `${SITE_GATE_COOKIE}=${clear ? "" : encodeURIComponent(gateCookieValue(password))}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    clear ? "Max-Age=0" : `Max-Age=${COOKIE_MAX_AGE}`,
  ];
  if (isSecureRequest(request)) parts.push("Secure");
  return parts.join("; ");
}

export function isStaticAssetPath(pathname: string): boolean {
  if (pathname.startsWith("/assets/")) return true;
  if (
    pathname.startsWith("/@") ||
    pathname.startsWith("/node_modules/") ||
    pathname.startsWith("/src/")
  ) {
    return true;
  }
  return /\.(?:js|css|map|svg|png|jpe?g|webp|gif|ico|woff2?|ttf|txt|webmanifest)$/i.test(pathname);
}

export function isPublicGatePath(pathname: string): boolean {
  return pathname === SITE_GATE_PATH || pathname === SITE_GATE_LOGOUT_PATH;
}

export function isStripeWebhookPath(pathname: string): boolean {
  return pathname === "/api/stripe/webhook" || pathname.startsWith("/api/stripe/webhook/");
}

function wantsHtml(request: Request): boolean {
  const accept = request.headers.get("accept") ?? "";
  return accept.includes("text/html") || accept.includes("application/xhtml");
}

function safeNext(raw: string | null): string {
  if (!raw) return "/";
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return "/";
  return raw;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function page(title: string, body: string, status: number, headers?: HeadersInit): Response {
  const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"/>
  <meta name="robots" content="noindex,nofollow"/>
  <title>${escapeHtml(title)}</title>
  <style>
    :root { color-scheme: dark; }
    body { margin:0; min-height:100vh; display:grid; place-items:center;
      font-family: system-ui, sans-serif; background:#071018; color:#e8f4ff; }
    main { width:min(24rem, calc(100vw - 2rem)); padding:1.75rem 1.5rem; border-radius:1rem;
      border:1px solid #1e3a4c; background:#0b1822; box-shadow:0 0 40px #00e5ff14; }
    h1 { margin:0 0 .35rem; font-size:1.35rem; letter-spacing:.04em; }
    p { margin:0 0 1.1rem; color:#9fb6c6; line-height:1.45; }
    label { display:block; font-size:.8rem; margin-bottom:.35rem; color:#c5d8e4; }
    input { width:100%; box-sizing:border-box; padding:.7rem .8rem; border-radius:.5rem;
      border:1px solid #2a4a5c; background:#071018; color:#e8f4ff; font-size:1rem; }
    button { margin-top:1rem; width:100%; padding:.75rem; border:0; border-radius:.5rem;
      background:#00e5ff; color:#071018; font-weight:700; cursor:pointer; font-size:1rem; }
    button:hover { filter:brightness(1.08); }
    .err { color:#ff8aa0; margin:0 0 1rem; }
  </style>
</head>
<body>
  <main>${body}</main>
</body>
</html>`;
  return new Response(html, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "referrer-policy": "same-origin",
      ...Object.fromEntries(new Headers(headers).entries()),
    },
  });
}

export function loginPageHtml(error?: string, next = "/"): Response {
  const err = error ? `<p class="err">${escapeHtml(error)}</p>` : "";
  return page(
    "Lumen — acceso",
    `<h1>Lumen</h1>
     <p>Este estudio es privado.</p>
     ${err}
     <form method="post" action="${SITE_GATE_PATH}">
       <input type="hidden" name="next" value="${escapeHtml(next)}"/>
       <label for="password">Contraseña</label>
       <input id="password" name="password" type="password" autocomplete="current-password" required autofocus/>
       <button type="submit">Entrar</button>
     </form>`,
    error ? 401 : 200,
  );
}

function misconfiguredPage(): Response {
  return page(
    "Lumen no está configurado",
    `<h1>Lumen</h1><p>Este sitio no está configurado. Falta <code>SITE_PASSWORD</code>.</p>`,
    403,
  );
}

function jsonUnauthorized(): Response {
  return new Response(JSON.stringify({ error: "No autorizado" }), {
    status: 401,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "www-authenticate": 'Form realm="Lumen"',
    },
  });
}

function originAllowed(request: Request): boolean {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite === "same-origin" || fetchSite === "none" || fetchSite === "same-site") return true;
  const origin = request.headers.get("origin");
  if (origin) {
    try {
      return origin === new URL(request.url).origin;
    } catch {
      return false;
    }
  }
  const referer = request.headers.get("referer");
  if (!referer) return true;
  try {
    return new URL(referer).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

async function handleAcceso(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const next = safeNext(url.searchParams.get("next"));
  const password = sitePassword();
  if (!password) {
    return isProduction()
      ? misconfiguredPage()
      : loginPageHtml("Este sitio no tiene contraseña configurada.", next);
  }
  if (request.method === "GET" || request.method === "HEAD") {
    if (hasValidGateCookie(request)) {
      return new Response(null, {
        status: 302,
        headers: { location: next, "cache-control": "no-store" },
      });
    }
    return loginPageHtml(undefined, next);
  }
  if (request.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405, headers: { allow: "GET, POST" } });
  }
  if (!originAllowed(request)) {
    return loginPageHtml("Origen no válido. Vuelve a intentarlo.", next);
  }
  let submitted = "";
  let formNext = next;
  try {
    const contentType = request.headers.get("content-type") ?? "";
    if (
      contentType.includes("application/x-www-form-urlencoded") ||
      contentType.includes("multipart/form-data")
    ) {
      const form = await request.formData();
      submitted = String(form.get("password") ?? "");
      formNext = safeNext(String(form.get("next") ?? next));
    } else {
      const text = await request.text();
      const params = new URLSearchParams(text);
      submitted = params.get("password") ?? "";
      formNext = safeNext(params.get("next") ?? next);
    }
  } catch {
    return loginPageHtml("No se pudo leer el formulario.", next);
  }
  if (!passwordMatches(submitted, password)) {
    return loginPageHtml("Contraseña incorrecta.", formNext);
  }
  return new Response(null, {
    status: 302,
    headers: {
      location: formNext,
      "set-cookie": serializeGateCookie(password, request),
      "cache-control": "no-store",
    },
  });
}

function handleLogout(request: Request): Response {
  const password = sitePassword() ?? "unused";
  return new Response(null, {
    status: 302,
    headers: {
      location: SITE_GATE_PATH,
      "set-cookie": serializeGateCookie(password, request, true),
      "cache-control": "no-store",
    },
  });
}

/**
 * Returns a Response to send immediately, or null to continue the request.
 * Covers HTML pages, server functions and API routes.
 */
export async function handleSiteGateRequest(request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname;

  if (isStripeWebhookPath(path) || isStaticAssetPath(path)) return null;

  if (path === SITE_GATE_LOGOUT_PATH) return handleLogout(request);
  if (path === SITE_GATE_PATH) return handleAcceso(request);

  const mode = gateMode();
  if (mode === "open") return null;
  if (mode === "misconfigured") {
    return wantsHtml(request) ? misconfiguredPage() : jsonUnauthorized();
  }
  if (hasValidGateCookie(request)) return null;
  if (wantsHtml(request) && request.method === "GET") {
    const next = path === "/" ? "/" : `${path}${url.search}`;
    return new Response(null, {
      status: 302,
      headers: {
        location: `${SITE_GATE_PATH}?next=${encodeURIComponent(safeNext(next))}`,
        "cache-control": "no-store",
      },
    });
  }
  return jsonUnauthorized();
}
