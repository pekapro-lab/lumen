import { getSql } from "@/lib/db";

export type GenerationKind = "image" | "video" | "text";

const MADRID = "Europe/Madrid";

/** Calendar day in Europe/Madrid, as YYYY-MM-DD. */
export function madridDay(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: MADRID,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function envInt(key: string, fallback: number): number {
  const raw = process.env[key]?.trim();
  if (!raw) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.floor(n);
}

/** Total generations (image + video + text) allowed per Madrid day. Default 20. */
export function dailyGenerationLimit(): number {
  return envInt("DAILY_GENERATION_LIMIT", 20);
}

/**
 * Video-only cap per Madrid day. Default 5, because video is far more expensive
 * on the shared xAI credit. Set it equal to DAILY_GENERATION_LIMIT to disable
 * the separate video cap.
 */
export function dailyVideoLimit(): number {
  return envInt("DAILY_VIDEO_LIMIT", 5);
}

function limitMessage(kind: GenerationKind): string {
  const total = dailyGenerationLimit();
  const videos = dailyVideoLimit();
  if (kind === "video") {
    return `Has llegado al límite diario de ${videos} vídeos (día de Madrid). Las imágenes y el texto pueden seguir disponibles. Vuelve a intentarlo mañana.`;
  }
  return `Has llegado al límite diario de ${total} generaciones (día de Madrid). Vuelve a intentarlo mañana.`;
}

function kindFlags(kind: GenerationKind): [number, number, number] {
  return [kind === "image" ? 1 : 0, kind === "video" ? 1 : 0, kind === "text" ? 1 : 0];
}

/**
 * Atomically reserve one generation on the Madrid calendar day. Returns an
 * error message (Spanish) when the total or video cap is reached. Call
 * {@link refundGeneration} if the xAI request then fails, so a failed attempt
 * does not burn the quota.
 */
export async function consumeGeneration(
  kind: GenerationKind,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const sql = await getSql();
  const day = madridDay();
  const [images, videos, texts] = kindFlags(kind);
  const rows = await sql.query<{ total: number }>(
    `WITH ins AS (
       INSERT INTO lumen_daily_usage (day, total, images, videos, texts)
       VALUES ($1, 1, $2, $3, $4)
       ON CONFLICT (day) DO UPDATE SET
         total = lumen_daily_usage.total + 1,
         images = lumen_daily_usage.images + EXCLUDED.images,
         videos = lumen_daily_usage.videos + EXCLUDED.videos,
         texts = lumen_daily_usage.texts + EXCLUDED.texts,
         updated_at = now()
       WHERE lumen_daily_usage.total < $5
         AND lumen_daily_usage.videos + EXCLUDED.videos <= $6
       RETURNING total
     )
     SELECT total FROM ins`,
    [day, images, videos, texts, dailyGenerationLimit(), dailyVideoLimit()],
  );
  if (rows.length === 0) return { ok: false, error: limitMessage(kind) };
  return { ok: true };
}

export async function refundGeneration(kind: GenerationKind): Promise<void> {
  const sql = await getSql();
  const day = madridDay();
  const [images, videos, texts] = kindFlags(kind);
  await sql.query(
    `UPDATE lumen_daily_usage
        SET total = GREATEST(total - 1, 0),
            images = GREATEST(images - $2, 0),
            videos = GREATEST(videos - $3, 0),
            texts = GREATEST(texts - $4, 0),
            updated_at = now()
      WHERE day = $1`,
    [day, images, videos, texts],
  );
}

/** Reserve quota, run the xAI call, and refund if it throws or returns ok:false. */
export async function withGenerationQuota<R>(
  kind: GenerationKind,
  run: () => Promise<R>,
): Promise<R | { ok: false; error: string }> {
  const slot = await consumeGeneration(kind);
  if (!slot.ok) return { ok: false, error: slot.error };
  try {
    const result = await run();
    if (
      result &&
      typeof result === "object" &&
      "ok" in result &&
      (result as { ok: boolean }).ok === false
    ) {
      await refundGeneration(kind);
    }
    return result;
  } catch (err) {
    await refundGeneration(kind);
    throw err;
  }
}
