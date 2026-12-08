const MAX_BODY_FIELDS = new Set(["name", "slug", "address", "contactEmail", "contactPhone"]);
const EMAIL_PATTERN = /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/;
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function cleanText(value, maxLength) {
  if (typeof value !== "string") return null;
  const cleaned = value.trim();
  return cleaned && cleaned.length <= maxLength ? cleaned : null;
}

function optionalText(value, maxLength) {
  if (value === undefined || value === null || value === "") return null;
  return cleanText(value, maxLength);
}

/**
 * Create a school and its first administrator from a verified Better Auth
 * identity. The caller must pass sessionUser from auth.api.getSession(), never
 * a user object supplied by the request body.
 *
 * D1 batch is used so the school, profile (when needed), identity link,
 * administrator membership and audit event commit or roll back together.
 */
export async function createSchoolForVerifiedUser({
  db,
  sessionUser,
  input,
  requestId = null,
  now = new Date().toISOString(),
  idFactory = () => crypto.randomUUID()
} = {}) {
  if (!db?.prepare || typeof db.batch !== "function") {
    return { ok: false, status: 503, error: "onboarding_unavailable" };
  }
  if (
    !sessionUser ||
    typeof sessionUser.id !== "string" || !sessionUser.id.trim() ||
    typeof sessionUser.email !== "string" ||
    !EMAIL_PATTERN.test(sessionUser.email.trim()) ||
    sessionUser.emailVerified !== true
  ) {
    return { ok: false, status: 403, error: "verified_account_required" };
  }
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, status: 400, error: "invalid_school_details" };
  }
  if (Object.keys(input).some((key) => !MAX_BODY_FIELDS.has(key))) {
    return { ok: false, status: 400, error: "unsupported_school_field" };
  }

  const name = cleanText(input.name, 160);
  const slug = cleanText(input.slug, 64);
  const address = optionalText(input.address, 300);
  const contactEmailRaw = optionalText(input.contactEmail, 254);
  const contactPhone = optionalText(input.contactPhone, 32);
  const email = sessionUser.email.trim().toLowerCase();
  const displayName = cleanText(sessionUser.name, 160);

  if (
    !name || name.length < 2 ||
    !slug || slug.length < 3 || !SLUG_PATTERN.test(slug) ||
    (input.address !== undefined && input.address !== null && input.address !== "" && !address) ||
    (input.contactEmail !== undefined && input.contactEmail !== null && input.contactEmail !== "" &&
      (!contactEmailRaw || !EMAIL_PATTERN.test(contactEmailRaw))) ||
    (input.contactPhone !== undefined && input.contactPhone !== null && input.contactPhone !== "" &&
      (!contactPhone || !/^[+0-9() .-]{7,32}$/.test(contactPhone))) ||
    !displayName
  ) {
    return { ok: false, status: 400, error: "invalid_school_details" };
  }

  const contactEmail = contactEmailRaw ? contactEmailRaw.toLowerCase() : email;
  if (requestId !== null && (typeof requestId !== "string" || requestId.length > 128)) {
    return { ok: false, status: 400, error: "invalid_request_id" };
  }
  if (typeof now !== "string" || !Number.isFinite(Date.parse(now))) {
    return { ok: false, status: 400, error: "invalid_timestamp" };
  }

  let profileId;
  try {
    const existingLink = await db.prepare(
      "SELECT profile_id FROM auth_identity_links WHERE auth_user_id = ? LIMIT 1"
    ).bind(sessionUser.id).first();
    profileId = existingLink?.profile_id || idFactory();
  } catch {
    return { ok: false, status: 503, error: "onboarding_unavailable" };
  }

  const schoolId = idFactory();
  const membershipId = idFactory();
  const auditId = idFactory();
  const statements = [];

  if (!profileId || typeof profileId !== "string") {
    return { ok: false, status: 503, error: "onboarding_unavailable" };
  }

  if (!profileIdIsLinked(profileId, sessionUser.id, input)) {
    // This branch is intentionally never used; profile/link creation below
    // is controlled by the result of the server-side identity-link lookup.
  }

  try {
    const linkedProfile = await db.prepare(
      "SELECT profile_id FROM auth_identity_links WHERE auth_user_id = ? LIMIT 1"
    ).bind(sessionUser.id).first();
    if (!linkedProfile) {
      statements.push(
        db.prepare(
          "INSERT INTO profiles (id, display_name, email, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"
        ).bind(profileId, displayName, email, now, now),
        db.prepare(
          "INSERT INTO auth_identity_links (id, auth_user_id, profile_id, created_at) VALUES (?, ?, ?, ?)"
        ).bind(idFactory(), sessionUser.id, profileId, now)
      );
    }
    statements.push(
      db.prepare(
        "INSERT INTO schools (id, name, slug, address, contact_email, contact_phone, timezone, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'Africa/Lagos', 'active', ?, ?)"
      ).bind(schoolId, name, slug, address, contactEmail, contactPhone, now, now),
      db.prepare(
        "INSERT INTO school_memberships (id, school_id, profile_id, role, status, created_at, updated_at) VALUES (?, ?, ?, 'school_admin', 'active', ?, ?)"
      ).bind(membershipId, schoolId, profileId, now, now),
      db.prepare(
        "INSERT INTO audit_logs (id, school_id, actor_membership_id, action, entity_type, entity_id, request_id, metadata_json, created_at) VALUES (?, ?, ?, 'school.created', 'school', ?, ?, ?, ?)"
      ).bind(auditId, schoolId, membershipId, schoolId, requestId,
        JSON.stringify({ initial_role: "school_admin" }), now)
    );
    await db.batch(statements);
  } catch (error) {
    const message = String(error?.message || "");
    const duplicate = /UNIQUE|unique constraint/i.test(message);
    return {
      ok: false,
      status: duplicate ? 409 : 503,
      error: duplicate ? "school_or_account_already_exists" : "onboarding_unavailable"
    };
  }

  return {
    ok: true,
    status: 201,
    school: { id: schoolId, name, slug, status: "active" },
    membership: { id: membershipId, role: "school_admin", status: "active" }
  };
}
