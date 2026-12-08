import { jsonResponse } from "./response.mjs";

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;
const MAX_OFFSET = 1000000;

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store"
    }
  });
}

function pagination(url) {
  const rawLimit = url.searchParams.get("limit");
  const rawOffset = url.searchParams.get("offset");
  if (rawLimit !== null && !/^\\d+$/.test(rawLimit)) return null;
  if (rawOffset !== null && !/^\\d+$/.test(rawOffset)) return null;
  const requestedLimit = rawLimit === null ? DEFAULT_LIMIT : Number(rawLimit);
  const offset = rawOffset === null ? 0 : Number(rawOffset);
  if (!Number.isSafeInteger(requestedLimit) || requestedLimit < 1 ||
      !Number.isSafeInteger(offset) || offset < 0 || offset > MAX_OFFSET) return null;
  return { limit: Math.min(requestedLimit, MAX_LIMIT), offset };
}

/**
 * Lists only active schools for the identity represented by the current
 * Better Auth session. School IDs and roles are read exclusively from D1.
 */
export async function handleMySchoolsApiRequest({ request, env, auth }) {
  const url = new URL(request.url);
  if (url.pathname !== "/api/me/schools") return null;
  if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405);

  let session;
  try {
    session = await auth?.api?.getSession({ headers: request.headers });
  } catch {
    return json({ error: "unauthorized" }, 401);
  }
  const authUserId = session?.user?.id;
  if (typeof authUserId !== "string" || !authUserId.trim() || !session?.session) {
    return json({ error: "unauthorized" }, 401);
  }

  const page = pagination(url);
  if (!page) return json({ error: "invalid_pagination" }, 400);

  try {
    const rows = await env.DB.prepare(
      "SELECT s.id, s.name, s.slug, s.timezone, sm.role, sm.created_at AS membership_created_at " +
      "FROM auth_identity_links ail " +
      "JOIN school_memberships sm ON sm.profile_id = ail.profile_id " +
      "JOIN schools s ON s.id = sm.school_id " +
      "WHERE ail.auth_user_id = ? AND sm.status = 'active' AND s.status = 'active' " +
      "ORDER BY s.name ASC, s.id ASC LIMIT ? OFFSET ?"
    ).bind(authUserId, page.limit + 1, page.offset).all();

    const result = rows?.results || [];
    const hasMore = result.length > page.limit;
    const schools = result.slice(0, page.limit);
    return json({
      schools,
      pagination: {
        limit: page.limit,
        offset: page.offset,
        hasMore
      }
    });
  } catch {
    return json({ error: "schools_unavailable" }, 503);
  }
}
