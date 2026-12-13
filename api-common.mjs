// Helpers shared by newer API modules. (Older modules keep private copies;
// consolidating them is a separate, behaviour-preserving cleanup.)
const MAX_BODY_BYTES = 16 * 1024;

export function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
  });
}

export function trustedOrigin(request, env) {
  const origin = request.headers.get("origin");
  if (!origin || typeof env?.BETTER_AUTH_TRUSTED_ORIGINS !== "string") return false;
  let parsed;
  try { parsed = new URL(origin); } catch { return false; }
  if (parsed.origin !== origin || parsed.protocol !== "https:") return false;
  return env.BETTER_AUTH_TRUSTED_ORIGINS.split(",").map((v) => v.trim()).filter(Boolean).includes(parsed.origin);
}

export async function readJson(request) {
  if (!(request.headers.get("content-type") || "").toLowerCase().startsWith("application/json")) {
    return { ok: false, status: 415, error: "json_content_type_required" };
  }
  const length = request.headers.get("content-length");
  if (length && (!/^\d+$/.test(length) || Number(length) > MAX_BODY_BYTES)) {
    return { ok: false, status: 413, error: "request_body_too_large" };
  }
  const reader = request.body?.getReader();
  if (!reader) return { ok: false, status: 400, error: "invalid_request_body" };
  const decoder = new TextDecoder();
  let raw = "", total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) {
        await reader.cancel();
        return { ok: false, status: 413, error: "request_body_too_large" };
      }
      raw += decoder.decode(value, { stream: true });
    }
    raw += decoder.decode();
    const value = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid");
    return { ok: true, value };
  } catch {
    return { ok: false, status: 400, error: "invalid_request_body" };
  }
}

/** Trimmed string within [min, max], else undefined. */
export function cleanText(value, min, max) {
  if (typeof value !== "string") return undefined;
  const result = value.trim();
  return result.length >= min && result.length <= max ? result : undefined;
}

export function safeId(value) {
  return typeof value === "string" && value.length > 0 && value.length <= 128 &&
    !value.includes("/") && value !== "." && value !== "..";
}
