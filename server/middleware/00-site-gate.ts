/**
 * Site-wide password gate. Runs before the PWA middleware and TanStack Start,
 * so HTML pages, /_serverFn and API routes are all covered. Static assets and
 * the Stripe webhook stay reachable.
 */
import { handleSiteGateRequest } from "../../src/lib/site-gate.server";

interface GateEvent {
  url: URL;
  req: Request | { method: string; headers: Headers; url?: string };
}

function toRequest(event: GateEvent): Request {
  if (event.req instanceof Request) return event.req;
  const headers = event.req.headers instanceof Headers ? event.req.headers : new Headers();
  return new Request(event.url, { method: event.req.method ?? "GET", headers });
}

export default async function siteGateMiddleware(
  event: GateEvent,
  next: () => unknown | Promise<unknown>,
): Promise<unknown> {
  const blocked = await handleSiteGateRequest(toRequest(event));
  if (blocked) return blocked;
  return next();
}
