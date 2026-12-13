import { resolveAuthenticatedSchoolContext } from "./auth-context.mjs";
import { requirePermission } from "./authorization.mjs";

const MAX_BODY_BYTES = 16 * 1024;
const STUDENT_STATUSES = new Set(["active", "withdrawn", "graduated", "transferred", "archived"]);
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function trustedOrigin(request, env) {
  const origin = request.headers.get("origin");
  if (!origin || typeof env?.BETTER_AUTH_TRUSTED_ORIGINS !== "string") return false;
  let parsed;
  try { parsed = new URL(origin); } catch { return false; }
  if (parsed.origin !== origin || parsed.protocol !== "https:") return false;
  return env.BETTER_AUTH_TRUSTED_ORIGINS.split(",").map((value) => value.trim()).filter(Boolean).includes(parsed.origin);
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
  });
}

async function readJson(request) {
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

function cleanText(value, min, max, nullable = false) {
  if (nullable && value === null) return null;
  if (typeof value !== "string") return undefined;
  const result = value.trim();
  return result.length >= min && result.length <= max ? result : undefined;
}

function validDate(value) {
  if (value === null) return true;
  if (typeof value !== "string" || !DATE_PATTERN.test(value)) return false;
  const date = new Date(value + "T00:00:00.000Z");
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function route(pathname) {
  const match = pathname.match(/^\/api\/schools\/([^/]+)\/students(?:\/([^/]+))?$/);
  if (!match) return null;
  let schoolId, studentId;
  try {
    schoolId = decodeURIComponent(match[1]);
    studentId = match[2] ? decodeURIComponent(match[2]) : null;
  } catch { return null; }
  if (!schoolId || schoolId.length > 128 || schoolId.includes("/") || schoolId === "." || schoolId === "..") return null;
  if (studentId && (!studentId || studentId.length > 128 || studentId.includes("/") || studentId === "." || studentId === "..")) return null;
  return { schoolId, studentId };
}

async function accessFor(request, env, auth, schoolId, permission) {
  const context = await resolveAuthenticatedSchoolContext({ auth, request, db: env.DB, selectedSchoolId: schoolId });
  if (!context.ok) return { ok: false, response: json({ error: context.error }, context.status) };
  const allowed = requirePermission(context.access, permission);
  if (!allowed.allowed) return { ok: false, response: json({ error: "permission_denied" }, 403) };
  // Parent/student roles have result-only access. Student records are never a
  // general directory; parents use the separately verified parent-link flow.
  if (!["school_admin", "principal", "head_teacher", "teacher"].includes(context.access.role)) {
    return { ok: false, response: json({ error: "permission_denied" }, 403) };
  }
  return { ok: true, context };
}

async function teacherCanReadClass(db, context, schoolId, sessionId, classId, armId) {
  if (context.access.role !== "teacher") return true;
  if (!sessionId || !classId) return false;
  const assignment = await db.prepare(
    "SELECT id FROM teacher_assignments WHERE school_id = ? AND teacher_membership_id = ? AND academic_session_id = ? AND class_id = ? AND (class_arm_id IS NULL OR class_arm_id = ?) LIMIT 1"
  ).bind(schoolId, context.access.membershipId, sessionId, classId, armId || null).first();
  return Boolean(assignment);
}

function auditStatement(db, { schoolId, membershipId, studentId, action, fields, requestId, now }) {
  return db.prepare(
    "INSERT INTO audit_logs (id, school_id, actor_membership_id, action, entity_type, entity_id, request_id, metadata_json, created_at) VALUES (?, ?, ?, ?, 'student', ?, ?, ?, ?)"
  ).bind(
    crypto.randomUUID(), schoolId, membershipId, action, studentId, requestId,
    JSON.stringify({ fields: [...fields].sort() }), now
  );
}

export async function handleStudentApiRequest({ request, env, auth }) {
  const url = new URL(request.url);
  const match = route(url.pathname);
  if (!match) return null;
  const { schoolId, studentId } = match;
  const method = request.method;

  if (method === "GET") {
    const result = await accessFor(request, env, auth, schoolId, "students:read");
    if (!result.ok) return result.response;
    try {
      if (studentId) {
        const student = await env.DB.prepare(
          "SELECT st.id, st.school_id, st.admission_number, st.first_name, st.middle_name, st.last_name, st.date_of_birth, st.status, st.created_at, st.updated_at FROM students st WHERE st.school_id = ? AND st.id = ? LIMIT 1"
        ).bind(schoolId, studentId).first();
        if (!student) return json({ error: "student_not_found" }, 404);
        if (result.context.access.role === "teacher") {
          const enrolment = await env.DB.prepare(
            "SELECT academic_session_id, class_id, class_arm_id FROM student_enrolments WHERE school_id = ? AND student_id = ? AND admission_status IN ('enrolled','promoted','repeated') ORDER BY enrolled_on DESC LIMIT 1"
          ).bind(schoolId, studentId).first();
          if (!enrolment || !(await teacherCanReadClass(env.DB, result.context, schoolId, enrolment.academic_session_id, enrolment.class_id, enrolment.class_arm_id))) {
            return json({ error: "student_not_found" }, 404);
          }
        }
        return json({ student });
      }

      const params = url.searchParams;
      const sessionId = params.get("academicSessionId");
      const classId = params.get("classId");
      const armId = params.get("classArmId");
      const status = params.get("status");
      const search = params.get("search");
      const rawLimit = params.get("limit");
      const rawOffset = params.get("offset");
      if ((rawLimit !== null && !/^\d{1,9}$/.test(rawLimit)) ||
          (rawOffset !== null && !/^\d{1,9}$/.test(rawOffset))) {
        return json({ error: "invalid_pagination" }, 400);
      }
      const limit = Math.min(Math.max(rawLimit === null ? 50 : Number(rawLimit), 1), 100);
      const offset = rawOffset === null ? 0 : Number(rawOffset);
      if (result.context.access.role === "teacher" &&
          !(await teacherCanReadClass(env.DB, result.context, schoolId, sessionId, classId, armId))) {
        return json({ error: "class_assignment_required" }, 403);
      }
      if (status && !STUDENT_STATUSES.has(status)) return json({ error: "invalid_status_filter" }, 400);
      if ([sessionId, classId, armId].some((value) => value && value.length > 128)) {
        return json({ error: "invalid_filter" }, 400);
      }
      const where = ["st.school_id = ?"];
      const values = [schoolId];
      if (status) { where.push("st.status = ?"); values.push(status); }
      if (search) {
        if (search.length > 100) return json({ error: "invalid_search" }, 400);
        // SQLite LIKE has no default escape character, so declare one and
        // escape the wildcard characters (and the escape character itself).
        where.push("(st.admission_number LIKE ? ESCAPE '\\' OR st.first_name LIKE ? ESCAPE '\\' OR st.middle_name LIKE ? ESCAPE '\\' OR st.last_name LIKE ? ESCAPE '\\')");
        const term = "%" + search.replace(/[\\%_]/g, "\\$&") + "%";
        values.push(term, term, term, term);
      }
      if (sessionId || classId || armId) {
        if (!sessionId || !classId) return json({ error: "session_and_class_required" }, 400);
        where.push("EXISTS (SELECT 1 FROM student_enrolments se WHERE se.school_id = st.school_id AND se.student_id = st.id AND se.academic_session_id = ? AND se.class_id = ? AND (? IS NULL OR se.class_arm_id = ?) AND se.admission_status IN ('enrolled','promoted','repeated'))");
        values.push(sessionId, classId, armId || null, armId || null);
      }
      const rows = await env.DB.prepare(
        "SELECT st.id, st.admission_number, st.first_name, st.middle_name, st.last_name, st.date_of_birth, st.status, st.created_at, st.updated_at FROM students st WHERE " +
        where.join(" AND ") + " ORDER BY st.last_name ASC, st.first_name ASC, st.admission_number ASC LIMIT ? OFFSET ?"
      ).bind(...values, limit, offset).all();
      return json({ students: rows?.results || [], pagination: { limit, offset } });
    } catch {
      return json({ error: "students_unavailable" }, 503);
    }
  }

  if (method === "POST" && !studentId) {
    if (!trustedOrigin(request, env)) return json({ error: "untrusted_origin" }, 403);
    const result = await accessFor(request, env, auth, schoolId, "students:manage");
    if (!result.ok) return result.response;
    const parsed = await readJson(request);
    if (!parsed.ok) return json({ error: parsed.error }, parsed.status);
    const input = parsed.value;
    const allowed = new Set(["admissionNumber", "firstName", "middleName", "lastName", "dateOfBirth", "academicSessionId", "classId", "classArmId", "enrolledOn"]);
    if (!Object.keys(input).length || Object.keys(input).some((key) => !allowed.has(key))) return json({ error: "invalid_student_input" }, 400);
    const admissionNumber = cleanText(input.admissionNumber, 1, 40);
    const firstName = cleanText(input.firstName, 1, 80);
    const middleName = input.middleName === undefined || input.middleName === null ? null : cleanText(input.middleName, 1, 80);
    const lastName = cleanText(input.lastName, 1, 80);
    const dateOfBirth = input.dateOfBirth === undefined ? null : input.dateOfBirth;
    if (!admissionNumber || !firstName || middleName === undefined || !lastName || !validDate(dateOfBirth)) {
      return json({ error: "invalid_student_input" }, 400);
    }
    const hasAnyEnrollment = ["academicSessionId", "classId", "classArmId", "enrolledOn"].some((key) => Object.hasOwn(input, key));
    if (hasAnyEnrollment && (!input.academicSessionId || !input.classId)) return json({ error: "complete_enrolment_required" }, 400);
    if (hasAnyEnrollment && (typeof input.academicSessionId !== "string" || typeof input.classId !== "string" ||
        input.academicSessionId.length > 128 || input.classId.length > 128 ||
        (input.classArmId != null && (typeof input.classArmId !== "string" || input.classArmId.length > 128)))) {
      return json({ error: "invalid_enrolment" }, 400);
    }
    const enrolledOn = input.enrolledOn || new Date().toISOString().slice(0, 10);
    if (hasAnyEnrollment && !validDate(enrolledOn)) return json({ error: "invalid_enrolment" }, 400);

    const now = new Date().toISOString(), id = crypto.randomUUID();
    try {
      if (hasAnyEnrollment) {
        const validClass = await env.DB.prepare(
          "SELECT c.id FROM classes c JOIN academic_sessions a ON a.school_id = c.school_id WHERE c.school_id = ? AND c.id = ? AND c.is_active = 1 AND a.id = ? AND a.status IN ('planned','active') AND (? IS NULL OR EXISTS (SELECT 1 FROM class_arms ca WHERE ca.school_id = c.school_id AND ca.class_id = c.id AND ca.id = ? AND ca.is_active = 1)) LIMIT 1"
        ).bind(schoolId, input.classId, input.academicSessionId, input.classArmId || null, input.classArmId || null).first();
        if (!validClass) return json({ error: "invalid_enrolment" }, 400);
      }
      const statements = [
        env.DB.prepare(
          "INSERT INTO students (id, school_id, admission_number, first_name, middle_name, last_name, date_of_birth, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)"
        ).bind(id, schoolId, admissionNumber, firstName, middleName, lastName, dateOfBirth, now, now)
      ];
      if (hasAnyEnrollment) {
        statements.push(env.DB.prepare(
          "INSERT INTO student_enrolments (id, school_id, student_id, academic_session_id, class_id, class_arm_id, admission_status, enrolled_on, created_at) VALUES (?, ?, ?, ?, ?, ?, 'enrolled', ?, ?)"
        ).bind(crypto.randomUUID(), schoolId, id, input.academicSessionId, input.classId, input.classArmId || null, enrolledOn, now));
      }
      statements.push(auditStatement(env.DB, {
        schoolId, membershipId: result.context.access.membershipId, studentId: id,
        action: "student.created", fields: Object.keys(input), requestId: request.headers.get("cf-ray"), now
      }));
      await env.DB.batch(statements);
      const student = await env.DB.prepare(
        "SELECT id, admission_number, first_name, middle_name, last_name, date_of_birth, status, created_at, updated_at FROM students WHERE school_id = ? AND id = ? LIMIT 1"
      ).bind(schoolId, id).first();
      return json({ student }, 201);
    } catch {
      return json({ error: "student_create_conflict_or_unavailable" }, 409);
    }
  }

  if (method === "PATCH" && studentId) {
    if (!trustedOrigin(request, env)) return json({ error: "untrusted_origin" }, 403);
    const result = await accessFor(request, env, auth, schoolId, "students:manage");
    if (!result.ok) return result.response;
    const parsed = await readJson(request);
    if (!parsed.ok) return json({ error: parsed.error }, parsed.status);
    const input = parsed.value;
    const allowed = new Set(["firstName", "middleName", "lastName", "dateOfBirth", "status"]);
    const keys = Object.keys(input);
    if (!keys.length || keys.some((key) => !allowed.has(key))) return json({ error: "invalid_student_update" }, 400);
    const updates = {};
    if (Object.hasOwn(input, "firstName")) updates.first_name = cleanText(input.firstName, 1, 80);
    if (Object.hasOwn(input, "middleName")) updates.middle_name = input.middleName === null ? null : cleanText(input.middleName, 1, 80);
    if (Object.hasOwn(input, "lastName")) updates.last_name = cleanText(input.lastName, 1, 80);
    if (Object.hasOwn(input, "dateOfBirth")) updates.date_of_birth = input.dateOfBirth;
    if (Object.hasOwn(input, "status")) updates.status = input.status;
    if (Object.values(updates).some((value) => value === undefined) ||
        (Object.hasOwn(updates, "date_of_birth") && !validDate(updates.date_of_birth)) ||
        (updates.status && !STUDENT_STATUSES.has(updates.status))) {
      return json({ error: "invalid_student_update" }, 400);
    }
    try {
      const existing = await env.DB.prepare("SELECT id FROM students WHERE school_id = ? AND id = ? LIMIT 1").bind(schoolId, studentId).first();
      if (!existing) return json({ error: "student_not_found" }, 404);
      const now = new Date().toISOString();
      const setClause = Object.keys(updates).map((column) => column + " = ?").join(", ");
      await env.DB.batch([
        env.DB.prepare("UPDATE students SET " + setClause + ", updated_at = ? WHERE school_id = ? AND id = ?")
          .bind(...Object.values(updates), now, schoolId, studentId),
        auditStatement(env.DB, {
          schoolId, membershipId: result.context.access.membershipId, studentId,
          action: "student.updated", fields: keys, requestId: request.headers.get("cf-ray"), now
        })
      ]);
      const student = await env.DB.prepare(
        "SELECT id, admission_number, first_name, middle_name, last_name, date_of_birth, status, created_at, updated_at FROM students WHERE school_id = ? AND id = ? LIMIT 1"
      ).bind(schoolId, studentId).first();
      return student ? json({ student }) : json({ error: "student_not_found" }, 404);
    } catch {
      return json({ error: "student_update_unavailable" }, 503);
    }
  }

  return json({ error: "method_not_allowed" }, 405);
}
