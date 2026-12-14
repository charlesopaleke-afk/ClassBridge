import { resolveAuthenticatedSchoolContext } from "./auth-context.mjs";
import { requirePermission } from "./authorization.mjs";
import { json, trustedOrigin, readJson, cleanText, safeId } from "./api-common.mjs";
import { LEVELS, DEFAULT_SUBJECTS, TERMS, STANDARD_GRADE_BANDS, academicSessionFor } from "./nigeria-defaults.mjs";

// Parents and students never browse school structure; staff roles do.
const STAFF_ROLES = new Set(["school_admin", "principal", "head_teacher", "teacher", "limited_support"]);
const LEVEL_NAMES = Object.keys(LEVELS);
const RESOURCES = new Set(["classes", "subjects", "class-subjects", "academic-setup"]);

function route(pathname) {
  const match = pathname.match(/^\/api\/schools\/([^/]+)\/(classes|subjects|class-subjects|academic-setup)(?:\/([^/]+)(?:\/(arms))?)?$/);
  if (!match) return null;
  let schoolId, itemId = null;
  try {
    schoolId = decodeURIComponent(match[1]);
    if (match[3]) itemId = decodeURIComponent(match[3]);
  } catch { return null; }
  if (!safeId(schoolId) || (itemId !== null && !safeId(itemId))) return null;
  return { schoolId, resource: match[2], itemId, sub: match[4] || null };
}

async function accessFor(request, env, auth, schoolId, permission) {
  const context = await resolveAuthenticatedSchoolContext({ auth, request, db: env.DB, selectedSchoolId: schoolId });
  if (!context.ok) return { ok: false, response: json({ error: context.error }, context.status) };
  if (!requirePermission(context.access, permission).allowed || !STAFF_ROLES.has(context.access.role)) {
    return { ok: false, response: json({ error: "permission_denied" }, 403) };
  }
  return { ok: true, context };
}

// When `onlyIfExists` is { table, id }, the audit row is written only if that
// row really exists, so a request that changed nothing leaves no audit trail.
function audit(db, { schoolId, membershipId, action, entityType, entityId, requestId, metadata, now, onlyIfExists }) {
  const values = [crypto.randomUUID(), schoolId, membershipId, action, entityType, entityId, requestId, JSON.stringify(metadata), now];
  if (!onlyIfExists) {
    return db.prepare(
      "INSERT INTO audit_logs (id, school_id, actor_membership_id, action, entity_type, entity_id, request_id, metadata_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).bind(...values);
  }
  const table = { class_arms: "class_arms", class_subjects: "class_subjects" }[onlyIfExists.table];
  return db.prepare(
    "INSERT INTO audit_logs (id, school_id, actor_membership_id, action, entity_type, entity_id, request_id, metadata_json, created_at) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM " + table + " WHERE id = ? AND school_id = ?)"
  ).bind(...values, onlyIfExists.id, schoolId);
}

function exactKeys(input, allowed) {
  const keys = Object.keys(input);
  return keys.length > 0 && keys.every((key) => allowed.has(key));
}

export async function handleAcademicsApiRequest({ request, env, auth }) {
  const url = new URL(request.url);
  const match = route(url.pathname);
  if (!match) return null;
  const { schoolId, resource, itemId, sub } = match;
  const method = request.method;
  const requestId = request.headers.get("cf-ray");

  // ---- Reads -------------------------------------------------------------
  if (method === "GET" && !itemId) {
    const result = await accessFor(request, env, auth, schoolId, "academics:read");
    if (!result.ok) return result.response;
    try {
      if (resource === "classes") {
        const [classes, arms] = await Promise.all([
          env.DB.prepare(
            "SELECT c.id, c.name, c.sort_order, c.is_active, l.name AS level FROM classes c JOIN school_levels l ON l.school_id = c.school_id AND l.id = c.level_id WHERE c.school_id = ? ORDER BY l.sort_order ASC, c.sort_order ASC, c.name ASC LIMIT 500"
          ).bind(schoolId).all(),
          env.DB.prepare(
            "SELECT id, class_id, name, is_active FROM class_arms WHERE school_id = ? ORDER BY name ASC LIMIT 2000"
          ).bind(schoolId).all()
        ]);
        const byClass = new Map();
        for (const arm of arms?.results || []) {
          if (!byClass.has(arm.class_id)) byClass.set(arm.class_id, []);
          byClass.get(arm.class_id).push({ id: arm.id, name: arm.name, isActive: arm.is_active === 1 });
        }
        return json({
          classes: (classes?.results || []).map((c) => ({
            id: c.id, name: c.name, level: c.level, sortOrder: c.sort_order,
            isActive: c.is_active === 1, arms: byClass.get(c.id) || []
          }))
        });
      }
      if (resource === "subjects") {
        const rows = await env.DB.prepare(
          "SELECT s.id, s.code, s.name, s.is_active, l.name AS level FROM subjects s LEFT JOIN school_levels l ON l.school_id = s.school_id AND l.id = s.level_id WHERE s.school_id = ? ORDER BY s.name ASC LIMIT 500"
        ).bind(schoolId).all();
        return json({
          subjects: (rows?.results || []).map((s) => ({
            id: s.id, code: s.code, name: s.name, level: s.level, isActive: s.is_active === 1
          }))
        });
      }
      if (resource === "class-subjects") {
        const sessionId = url.searchParams.get("academicSessionId");
        if (!safeId(sessionId)) return json({ error: "academic_session_required" }, 400);
        const rows = await env.DB.prepare(
          "SELECT id, class_id, subject_id, academic_session_id, is_required FROM class_subjects WHERE school_id = ? AND academic_session_id = ? LIMIT 2000"
        ).bind(schoolId, sessionId).all();
        return json({
          assignments: (rows?.results || []).map((r) => ({
            id: r.id, classId: r.class_id, subjectId: r.subject_id,
            academicSessionId: r.academic_session_id, isRequired: r.is_required === 1
          }))
        });
      }
    } catch {
      return json({ error: "academics_unavailable" }, 503);
    }
    return json({ error: "method_not_allowed" }, 405);
  }

  // ---- Writes (all POST) ---------------------------------------------------
  if (method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!RESOURCES.has(resource)) return json({ error: "not_found" }, 404);
  if (!trustedOrigin(request, env)) return json({ error: "untrusted_origin" }, 403);
  const result = await accessFor(request, env, auth, schoolId, "academics:manage");
  if (!result.ok) return result.response;
  const membershipId = result.context.access.membershipId;
  const now = new Date().toISOString();
  const common = { schoolId, membershipId, requestId, now };

  // One-click Nigerian structure: levels, Nursery 1 - SSS 3 with arm A, and the
  // standard subject catalogue. Safe to repeat: existing rows are left alone.
  if (resource === "academic-setup" && !itemId) {
    const statements = [];
    // The current Nigerian academic session (September-July) with its three terms.
    const sessionName = academicSessionFor(new Date(now));
    const startYear = Number(sessionName.slice(0, 4));
    statements.push(env.DB.prepare(
      "INSERT OR IGNORE INTO academic_sessions (id, school_id, name, starts_on, ends_on, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'active', ?, ?)"
    ).bind(crypto.randomUUID(), schoolId, sessionName, startYear + "-09-01", (startYear + 1) + "-07-31", now, now));
    TERMS.forEach((termName, index) => statements.push(env.DB.prepare(
      "INSERT OR IGNORE INTO academic_terms (id, school_id, session_id, name, sequence_number, status, created_at, updated_at) SELECT ?, school_id, id, ?, ?, 'planned', ?, ? FROM academic_sessions WHERE school_id = ? AND name = ?"
    ).bind(crypto.randomUUID(), termName, index + 1, now, now, schoolId, sessionName)));
    LEVEL_NAMES.forEach((name, index) => statements.push(env.DB.prepare(
      "INSERT OR IGNORE INTO school_levels (id, school_id, name, display_name, sort_order, is_active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)"
    ).bind(crypto.randomUUID(), schoolId, name, name, index + 1, now)));
    let order = 0;
    for (const [levelName, names] of Object.entries(LEVELS)) {
      for (const name of names) {
        order += 1;
        statements.push(env.DB.prepare(
          "INSERT OR IGNORE INTO classes (id, school_id, level_id, name, sort_order, is_active, created_at) SELECT ?, ?, id, ?, ?, 1, ? FROM school_levels WHERE school_id = ? AND name = ?"
        ).bind(crypto.randomUUID(), schoolId, name, order, now, schoolId, levelName));
        statements.push(env.DB.prepare(
          "INSERT OR IGNORE INTO class_arms (id, school_id, class_id, name, is_active, created_at) SELECT ?, c.school_id, c.id, 'A', 1, ? FROM classes c WHERE c.school_id = ? AND c.name = ?"
        ).bind(crypto.randomUUID(), now, schoolId, name));
      }
    }
    for (const subject of DEFAULT_SUBJECTS) {
      statements.push(env.DB.prepare(
        "INSERT OR IGNORE INTO subjects (id, school_id, level_id, code, name, is_active, created_at) SELECT ?, ?, (SELECT id FROM school_levels WHERE school_id = ? AND name = ?), ?, ?, 1, ?"
      ).bind(crypto.randomUUID(), schoolId, schoolId, subject.level, subject.code, subject.name, now));
    }
    // Active grading scheme (A-F). Band maximums stop just below the next band's minimum.
    statements.push(env.DB.prepare(
      "INSERT OR IGNORE INTO grading_schemes (id, school_id, name, version, status, rounding_policy, created_at, activated_at) VALUES (?, ?, 'Standard A-F', 1, 'active', 'half_up', ?, ?)"
    ).bind(crypto.randomUUID(), schoolId, now, now));
    STANDARD_GRADE_BANDS.forEach((band, index) => statements.push(env.DB.prepare(
      "INSERT OR IGNORE INTO grade_bands (id, school_id, grading_scheme_id, min_score, max_score, grade_label, remark, sort_order) SELECT ?, school_id, id, ?, ?, ?, ?, ? FROM grading_schemes WHERE school_id = ? AND name = 'Standard A-F' AND version = 1"
    ).bind(crypto.randomUUID(), band.min, index === 0 ? 100 : STANDARD_GRADE_BANDS[index - 1].min - 0.01, band.grade, band.remark, index + 1, schoolId)));
    statements.push(audit(env.DB, { ...common, action: "academics.nigerian_setup_applied", entityType: "school", entityId: schoolId,
      metadata: { classes: order, subjects: DEFAULT_SUBJECTS.length, session: sessionName } }));
    try {
      await env.DB.batch(statements);
      return json({ ok: true, academicSession: sessionName, classes: order, subjects: DEFAULT_SUBJECTS.length }, 201);
    } catch {
      return json({ error: "academic_setup_unavailable" }, 503);
    }
  }

  const readBody = async () => {
    const parsed = await readJson(request);
    return parsed.ok ? { value: parsed.value } : { response: json({ error: parsed.error }, parsed.status) };
  };

  // Add a class (and its level if this school does not have it yet).
  if (resource === "classes" && !itemId) {
    const body = await readBody();
    if (body.response) return body.response;
    const input = body.value;
    const name = cleanText(input.name, 1, 60), level = input.level;
    if (!exactKeys(input, new Set(["name", "level"])) || !name || !LEVEL_NAMES.includes(level)) {
      return json({ error: "invalid_class" }, 400);
    }
    const id = crypto.randomUUID();
    try {
      await env.DB.batch([
        env.DB.prepare(
          "INSERT OR IGNORE INTO school_levels (id, school_id, name, display_name, sort_order, is_active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)"
        ).bind(crypto.randomUUID(), schoolId, level, level, LEVEL_NAMES.indexOf(level) + 1, now),
        env.DB.prepare(
          "INSERT INTO classes (id, school_id, level_id, name, sort_order, is_active, created_at) SELECT ?, ?, id, ?, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM classes WHERE school_id = ?), 1, ? FROM school_levels WHERE school_id = ? AND name = ?"
        ).bind(id, schoolId, name, schoolId, now, schoolId, level),
        audit(env.DB, { ...common, action: "class.created", entityType: "class", entityId: id, metadata: { name, level } })
      ]);
      return json({ class: { id, name, level, arms: [] } }, 201);
    } catch {
      return json({ error: "class_conflict_or_unavailable" }, 409);
    }
  }

  // Add an arm (A, B, Blue, Gold ...) to a class.
  if (resource === "classes" && itemId && sub === "arms") {
    const body = await readBody();
    if (body.response) return body.response;
    const input = body.value;
    const name = cleanText(input.name, 1, 30);
    if (!exactKeys(input, new Set(["name"])) || !name) return json({ error: "invalid_arm" }, 400);
    const id = crypto.randomUUID();
    try {
      const results = await env.DB.batch([
        env.DB.prepare(
          "INSERT INTO class_arms (id, school_id, class_id, name, is_active, created_at) SELECT ?, school_id, id, ?, 1, ? FROM classes WHERE school_id = ? AND id = ?"
        ).bind(id, name, now, schoolId, itemId),
        audit(env.DB, { ...common, action: "class_arm.created", entityType: "class", entityId: itemId, metadata: { name }, onlyIfExists: { table: "class_arms", id } })
      ]);
      if (Number(results?.[0]?.meta?.changes ?? 1) !== 1) return json({ error: "class_not_found" }, 404);
      return json({ arm: { id, name, isActive: true } }, 201);
    } catch {
      return json({ error: "arm_conflict_or_unavailable" }, 409);
    }
  }

  // Add a subject to the school's catalogue.
  if (resource === "subjects" && !itemId) {
    const body = await readBody();
    if (body.response) return body.response;
    const input = body.value;
    const name = cleanText(input.name, 2, 100);
    const code = input.code === undefined || input.code === null ? null : cleanText(input.code, 2, 12);
    const level = input.level === undefined ? null : input.level;
    if (!exactKeys(input, new Set(["name", "code", "level"])) || !name || code === undefined ||
        (level !== null && !LEVEL_NAMES.includes(level))) {
      return json({ error: "invalid_subject" }, 400);
    }
    const id = crypto.randomUUID();
    try {
      await env.DB.batch([
        env.DB.prepare(
          "INSERT INTO subjects (id, school_id, level_id, code, name, is_active, created_at) SELECT ?, ?, (SELECT id FROM school_levels WHERE school_id = ? AND name = ?), ?, ?, 1, ?"
        ).bind(id, schoolId, schoolId, level, code && code.toUpperCase(), name, now),
        audit(env.DB, { ...common, action: "subject.created", entityType: "subject", entityId: id, metadata: { name } })
      ]);
      return json({ subject: { id, name, code: code && code.toUpperCase(), level, isActive: true } }, 201);
    } catch {
      return json({ error: "subject_conflict_or_unavailable" }, 409);
    }
  }

  // Offer a subject to a class for one academic session.
  if (resource === "class-subjects" && !itemId) {
    const body = await readBody();
    if (body.response) return body.response;
    const input = body.value;
    if (!exactKeys(input, new Set(["classId", "subjectId", "academicSessionId", "isRequired"])) ||
        !safeId(input.classId) || !safeId(input.subjectId) || !safeId(input.academicSessionId) ||
        (input.isRequired !== undefined && typeof input.isRequired !== "boolean")) {
      return json({ error: "invalid_assignment" }, 400);
    }
    const id = crypto.randomUUID();
    try {
      const results = await env.DB.batch([
        env.DB.prepare(
          "INSERT INTO class_subjects (id, school_id, class_id, subject_id, academic_session_id, is_required, created_at) SELECT ?, c.school_id, c.id, s.id, a.id, ?, ? FROM classes c JOIN subjects s ON s.school_id = c.school_id JOIN academic_sessions a ON a.school_id = c.school_id WHERE c.school_id = ? AND c.id = ? AND c.is_active = 1 AND s.id = ? AND s.is_active = 1 AND a.id = ?"
        ).bind(id, input.isRequired === false ? 0 : 1, now, schoolId, input.classId, input.subjectId, input.academicSessionId),
        audit(env.DB, { ...common, action: "class_subject.assigned", entityType: "class", entityId: input.classId,
          metadata: { subject_id: input.subjectId, academic_session_id: input.academicSessionId },
          onlyIfExists: { table: "class_subjects", id } })
      ]);
      if (Number(results?.[0]?.meta?.changes ?? 1) !== 1) return json({ error: "class_subject_or_session_not_found" }, 404);
      return json({ assignment: { id, classId: input.classId, subjectId: input.subjectId,
        academicSessionId: input.academicSessionId, isRequired: input.isRequired !== false } }, 201);
    } catch {
      return json({ error: "assignment_conflict_or_unavailable" }, 409);
    }
  }

  return json({ error: "method_not_allowed" }, 405);
}
