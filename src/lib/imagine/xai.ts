/** Base URL of the xAI API. Override with XAI_API_BASE for tests (a local mock). */
export function xaiApi(): string {
  const v = process.env["XAI_API_BASE"]?.trim().replace(/\/+$/, "");
  return v || "https://api.x.ai/v1";
}

export function xaiKey(): string | undefined {
  const v = process.env["XAI_API_KEY"]?.trim();
  return v || undefined;
}
