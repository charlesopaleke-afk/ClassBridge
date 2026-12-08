import { resolveAuthenticatedSchoolContext } from "./auth-context.mjs";
import { requirePermission } from "./authorization.mjs";
import { createSchoolForVerifiedUser } from "./school-onboarding.mjs";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^[+0-9() .-]{7,32}$/;
const MAX_BODY_BYTES = 16 * 1024;

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store"
    }
  });
}

function trustedOrigin(request, env) {
  const origin = request.headers.get("origin");
  if (!origin || typeof env?.BETTER_AUTH_TRUSTED_ORIGINS !== "string") return false;
  let parsed;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  if (parsed.origin !== origin || parsed.protocol !== "https:") return false;
  const allowed = env.BETTER_AUTH_TRUSTED_ORIGINS.split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  return allowed.includes(parsed.origin);
}

function clean(value, max) {
  if (typeof value !== "string") return null;
  const result = value.trim();
  return result.length > 0 && result.length <= max ? result : null;
}

async function readJson(request) {
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    return { ok: false, status: 415, error: "json_content_type_required" };
  }
  const length = request.headers.get("content-length");
  if (length && (!/^\d+$/.test(length) || Number(length) > MAX_BODY_BYTES)) {
    return { ok: false, status: 413, error: "request_body_too_large" };
  }
  let raw = "";
  const reader = request.body?.getReader();
  if (!reader) return { ok: false, status: 400, error: "invalid_request_body" };
  const decoder = new TextDecoder();
  let total = 0;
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
  } catch {
    return { ok: false, status: 400, error: "invalid_request_body" };
  }
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      return { ok: false, status: 400, error: "invalid_request_body" };
    }
    return { ok: true, value };
  } catch {
    return { ok: false, status: 400, error: "invalid_request_body" };
  }
}

function schoolRoute(pathname) {
  const match = pathname.match(/^\/api\/schools\/([^/]+)(?:\/(context|memberships))?$/);
  if (!match) return null;
  let id;
  try {
    id = decodeURIComponent(match[1]);
  } catch {
    return null;
  }
  if (!id || id.length > 128 || id.includes("/") || id === "." || id === "..") return null;
  return { schoolId: id, resource: match[2] || "school" };
}

async function resolveAccess({ request, env, auth, schoolId, permission }) {
  const context = await resolveAuthenticatedSchoolContext({
    auth, request, db: env.DB, selectedSchoolId: schoolId
  });
  if (!context.ok) return { ok: false, response: json({ error: context.error }, context.status) };
  const permitted = requirePermission(context.access, permission);
  if (!permitted.allowed) {
    return { ok: false, response: json({ error: "permission_denied" }, 403) };
  }
  return { ok: true, context };
}

export async function handleSchoolApiRequest({ request, env, auth }) {
  const url = new URL(request.url);

  if (url.pathname === "/api/schools" && request.method === "POST") {
    if (!trustedOrigin(request, env)) return json({ error: "untrusted_origin" }, 403);
    const parsed = await readJson(request);
    if (!parsed.ok) return json({ error: parsed.error }, parsed.status);
    let session;
    try {
      session = await auth?.api?.getSession({ headers: request.headers });
    } catch {
      return json({ error: "unauthorized" }, 401);
    }
    if (!session?.user || !session?.session) return json({ error: "unauthorized" }, 401);
    const result = await createSchoolForVerifiedUser({
      db: env.DB,
      sessionUser: session.user,
      input: parsed.value,
      requestId: request.headers.get("cf-ray")
    });
    return json(result, result.status);
  }

  const route = schoolRoute(url.pathname);
  if (!route) return null;

  const { schoolId, resource } = route;
  if (resource === "context" && request.method === "GET") {
    const result = await resolveAccess({ request, env, auth, schoolId, permission: "school:read" });
    if (!result.ok) return result.response;
    return json({
      schoolId,
      membershipId: result.context.access.membershipId,
      profileId: result.context.profileId,
      role: result.context.access.role,
      permissions: result.context.access.permissions
    });
  }

  if (resource === "school" && request.method === "GET") {
    const result = await resolveAccess({ request, env, auth, schoolId, permission: "school:read" });
    if (!result.ok) return result.response;
    try {
      const school = await env.DB.prepare(
        "SELECT id, name, slug, address, contact_email, contact_phone, timezone, status, created_at, updated_at FROM schools WHERE id = ? AND status = 'active' LIMIT 1"
      ).bind(schoolId).first();
      if (!school) return json({ error: "school_not_found" }, 404);
      return json({ school });
    } catch {
      return json({ error: "school_unavailable" }, 503);
    }
  }

  if (resource === "memberships" && request.method === "GET") {
    const result = await resolveAccess({ request, env, auth, schoolId, permission: "memberships:read" });
    if (!result.ok) return result.response;
    try {
      const rows = await env.DB.prepare(
        "SELECT sm.id, sm.profile_id, p.display_name, p.email, sm.role, sm.status, sm.created_at, sm.updated_at FROM school_memberships sm JOIN profiles p ON p.id = sm.profile_id WHERE sm.school_id = ? ORDER BY sm.created_at ASC, sm.id ASC LIMIT 100"
      ).bind(schoolId).all();
      return json({ memberships: rows?.results || [], limit: 100 });
    } catch {
      return json({ error: "memberships_unavailable" }, 503);
    }
  }

  if (resource === "school" && request.method === "PATCH") {
    if (!trustedOrigin(request, env)) return json({ error: "untrusted_origin" }, 403);
    const result = await resolveAccess({ request, env, auth, schoolId, permission: "school:manage" });
    if (!result.ok) return result.response;
    const parsed = await readJson(request);
    if (!parsed.ok) return json({ error: parsed.error }, parsed.status);
    const input = parsed.value;
    const allowed = new Set(["name", "address", "contactEmail", "contactPhone"]);
    const keys = Object.keys(input);
    if (!keys.length || keys.some((key) => !allowed.has(key))) {
      return json({ error: "invalid_school_update" }, 400);
    }

    const updates = {};
    if (Object.hasOwn(input, "name")) {
      const value = clean(input.name, 160);
      if (!value || value.length < 2) return json({ error: "invalid_school_update" }, 400);
      updates.name = value;
    }
    if (Object.hasOwn(input, "address")) {
      if (input.address !== null && typeof input.address !== "string") {
        return json({ error: "invalid_school_update" }, 400);
      }
      const value = input.address === null ? null : input.address.trim();
      if (value !== null && value.length > 300) return json({ error: "invalid_school_update" }, 400);
      updates.address = value || null;
    }
    if (Object.hasOwn(input, "contactEmail")) {
      if (input.contactEmail !== null) {
        const value = clean(input.contactEmail, 254);
        if (!value || !EMAIL_PATTERN.test(value)) return json({ error: "invalid_school_update" }, 400);
        updates.contact_email = value.toLowerCase();
      } else updates.contact_email = null;
    }
    if (Object.hasOwn(input, "contactPhone")) {
      if (input.contactPhone !== null) {
        const value = clean(input.contactPhone, 32);
        if (!value || !PHONE_PATTERN.test(value)) return json({ error: "invalid_school_update" }, 400);
        updates.contact_phone = value;
      } else updates.contact_phone = null;
    }

    try {
      const current = await env.DB.prepare(
        "SELECT id FROM schools WHERE id = ? AND status = 'active' LIMIT 1"
      ).bind(schoolId).first();
      if (!current) return json({ error: "school_not_found" }, 404);

      const now = new Date().toISOString();
      const setClause = Object.keys(updates).map((column) => column + " = ?").join(", ");
      const values = Object.values(updates);
      const update = env.DB.prepare(
        "UPDATE schools SET " + setClause + ", updated_at = ? WHERE id = ? AND status = 'active'"
      ).bind(...values, now, schoolId);
      const audit = env.DB.prepare(
        "INSERT INTO audit_logs (id, school_id, actor_membership_id, action, entity_type, entity_id, request_id, metadata_json, created_at) SELECT ?, ?, ?, 'school.updated', 'school', ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM schools WHERE id = ? AND status = 'active' AND updated_at = ?)"
      ).bind(
        crypto.randomUUID(), schoolId, result.context.access.membershipId,
        schoolId, request.headers.get("cf-ray"),
        JSON.stringify({ fields: Object.keys(updates).sort() }), now, schoolId, now
      );
      await env.DB.batch([update, audit]);
      const school = await env.DB.prepare(
        "SELECT id, name, slug, address, contact_email, contact_phone, timezone, status, created_at, updated_at FROM schools WHERE id = ? LIMIT 1"
      ).bind(schoolId).first();
      if (!school) return json({ error: "school_not_found" }, 404);
      return json({ school });
    } catch {
      return json({ error: "school_update_unavailable" }, 503);
    }
  }

  return json({ error: "method_not_allowed" }, 405);
}
