import { resolveAuthenticatedSchoolContext } from "./auth-context.mjs";
import { requirePermission } from "./authorization.mjs";
import { authorizeTeacherAssignment } from "./resource-authorization.mjs";
import { saveResultScoreBatch } from "./result-workflow.mjs";
import { json, trustedOrigin, readJson, safeId } from "./api-common.mjs";
import { DEFAULT_ASSESSMENT_COMPONENTS } from "./nigeria-defaults.mjs";

// Roles that may see result sheets in any state. Parents and students only ever
// see published results, through a separate flow.
const SHEET_READERS = new Set(["school_admin", "principal", "head_teacher", "teacher"]);
const DEFAULT_TEMPLATE_NAME = "Standard CA and examination";

function route(pathname) {
  const match = pathname.match(/^\/api\/schools\/([^/]+)\/(result-sheets|teacher-assignments)(?:\/([^/]+)(?:\/(scores))?)?$/);
  if (!match) return null;
  let schoolId, itemId = null;
  try {
    schoolId = decodeURIComponent(match[1]);
    if (match[3]) itemId = decodeURIComponent(match[3]);
  } catch { return null; }
  if (!safeId(schoolId) || (itemId !== null && !safeId(itemId))) return null;
  return { schoolId, resource: match[2], itemId, sub: match[4] || null };
}

async function accessFor(request, env, auth, schoolId, permission, roles) {
  const context = await resolveAuthenticatedSchoolContext({ auth, request, db: env.DB, selectedSchoolId: schoolId });
  if (!context.ok) return { ok: false, response: json({ error: context.error }, context.status) };
  if (!requirePermission(context.access, permission).allowed || (roles && !roles.has(context.access.role))) {
    return { ok: false, response: json({ error: "permission_denied" }, 403) };
  }
  return { ok: true, context };
}

async function teacherAssignmentFor(db, schoolId, membershipId, scope) {
  return db.prepare(
    "SELECT id, school_id, teacher_membership_id, academic_session_id, class_id, class_arm_id, subject_id FROM teacher_assignments WHERE school_id = ? AND teacher_membership_id = ? AND academic_session_id = ? AND class_id = ? AND subject_id = ? AND (class_arm_id IS NULL OR class_arm_id = ?) LIMIT 1"
  ).bind(schoolId, membershipId, scope.academicSessionId, scope.classId, scope.subjectId, scope.classArmId ?? null).first();
}

async function authorizeScope(db, context, schoolId, scope, permission) {
  const assignment = context.access.role === "teacher"
    ? await teacherAssignmentFor(db, schoolId, context.access.membershipId, scope) : null;
  return authorizeTeacherAssignment({ access: context.access, assignment, schoolId, permission, ...scope });
}

export async function handleResultsApiRequest({ request, env, auth }) {
  const url = new URL(request.url);
  const match = route(url.pathname);
  if (!match) return null;
  const { schoolId, resource, itemId, sub } = match;
  const method = request.method;
  const requestId = request.headers.get("cf-ray");

  // ---- Teacher assignments (who may enter scores for what) -----------------
  if (resource === "teacher-assignments") {
    if (method !== "POST" || itemId) return json({ error: "method_not_allowed" }, 405);
    if (!trustedOrigin(request, env)) return json({ error: "untrusted_origin" }, 403);
    const result = await accessFor(request, env, auth, schoolId, "academics:manage");
    if (!result.ok) return result.response;
    const parsed = await readJson(request);
    if (!parsed.ok) return json({ error: parsed.error }, parsed.status);
    const input = parsed.value;
    const allowed = new Set(["membershipId", "academicSessionId", "classId", "classArmId", "subjectId"]);
    if (Object.keys(input).some((k) => !allowed.has(k)) || !safeId(input.membershipId) ||
        !safeId(input.academicSessionId) || !safeId(input.classId) || !safeId(input.subjectId) ||
        (input.classArmId != null && !safeId(input.classArmId))) {
      return json({ error: "invalid_assignment" }, 400);
    }
    const id = crypto.randomUUID(), now = new Date().toISOString();
    try {
      const results = await env.DB.batch([
        env.DB.prepare(
          "INSERT INTO teacher_assignments (id, school_id, teacher_membership_id, academic_session_id, class_id, class_arm_id, subject_id, created_at) SELECT ?, m.school_id, m.id, a.id, c.id, ?, s.id, ? FROM school_memberships m JOIN academic_sessions a ON a.school_id = m.school_id JOIN classes c ON c.school_id = m.school_id JOIN subjects s ON s.school_id = m.school_id WHERE m.school_id = ? AND m.id = ? AND m.role = 'teacher' AND m.status = 'active' AND a.id = ? AND c.id = ? AND s.id = ? AND (? IS NULL OR EXISTS (SELECT 1 FROM class_arms ca WHERE ca.school_id = c.school_id AND ca.class_id = c.id AND ca.id = ?))"
        ).bind(id, input.classArmId ?? null, now, schoolId, input.membershipId, input.academicSessionId, input.classId, input.subjectId, input.classArmId ?? null, input.classArmId ?? null),
        env.DB.prepare(
          "INSERT INTO audit_logs (id, school_id, actor_membership_id, action, entity_type, entity_id, request_id, metadata_json, created_at) SELECT ?, ?, ?, 'teacher_assignment.created', 'teacher_assignment', ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM teacher_assignments WHERE id = ? AND school_id = ?)"
        ).bind(crypto.randomUUID(), schoolId, result.context.access.membershipId, id, requestId,
          JSON.stringify({ teacher_membership_id: input.membershipId, class_id: input.classId, subject_id: input.subjectId }), now, id, schoolId)
      ]);
      if (Number(results?.[0]?.meta?.changes ?? 1) !== 1) return json({ error: "assignment_scope_not_found" }, 404);
      return json({ assignment: { id, ...input, classArmId: input.classArmId ?? null } }, 201);
    } catch {
      return json({ error: "assignment_conflict_or_unavailable" }, 409);
    }
  }

  // ---- Open (or create) a result sheet --------------------------------------
  if (method === "POST" && !itemId) {
    if (!trustedOrigin(request, env)) return json({ error: "untrusted_origin" }, 403);
    const result = await accessFor(request, env, auth, schoolId, "results:enter_scores", SHEET_READERS);
    if (!result.ok) return result.response;
    const parsed = await readJson(request);
    if (!parsed.ok) return json({ error: parsed.error }, parsed.status);
    const input = parsed.value;
    const allowed = new Set(["academicTermId", "classId", "classArmId", "subjectId"]);
    if (Object.keys(input).some((k) => !allowed.has(k)) || !safeId(input.academicTermId) ||
        !safeId(input.classId) || !safeId(input.subjectId) || (input.classArmId != null && !safeId(input.classArmId))) {
      return json({ error: "invalid_result_sheet" }, 400);
    }
    const armId = input.classArmId ?? null;
    const membershipId = result.context.access.membershipId;
    const now = new Date().toISOString();
    try {
      const term = await env.DB.prepare(
        "SELECT id, session_id FROM academic_terms WHERE school_id = ? AND id = ? LIMIT 1"
      ).bind(schoolId, input.academicTermId).first();
      if (!term) return json({ error: "term_not_found" }, 404);
      const scope = { academicSessionId: term.session_id, classId: input.classId, classArmId: armId, subjectId: input.subjectId };

      const authorized = await authorizeScope(env.DB, result.context, schoolId, scope, "results:enter_scores");
      if (!authorized.allowed) return json({ error: authorized.reason }, 403);

      const offered = await env.DB.prepare(
        "SELECT 1 AS ok FROM class_subjects WHERE school_id = ? AND class_id = ? AND subject_id = ? AND academic_session_id = ? LIMIT 1"
      ).bind(schoolId, scope.classId, scope.subjectId, scope.academicSessionId).first();
      if (!offered) return json({ error: "subject_not_offered_to_class" }, 409);
      if (armId) {
        const arm = await env.DB.prepare("SELECT 1 AS ok FROM class_arms WHERE school_id = ? AND class_id = ? AND id = ?")
          .bind(schoolId, scope.classId, armId).first();
        if (!arm) return json({ error: "class_arm_not_found" }, 404);
      }

      const existing = await env.DB.prepare(
        "SELECT id, status FROM result_sheets WHERE school_id = ? AND academic_term_id = ? AND class_id = ? AND subject_id = ? AND COALESCE(class_arm_id, '') = COALESCE(?, '') AND status <> 'archived' LIMIT 1"
      ).bind(schoolId, term.id, scope.classId, scope.subjectId, armId).first();
      if (existing) return json({ resultSheet: { id: existing.id, status: existing.status }, created: false });

      const scheme = await env.DB.prepare(
        "SELECT id FROM grading_schemes WHERE school_id = ? AND status = 'active' ORDER BY version DESC LIMIT 1"
      ).bind(schoolId).first();
      if (!scheme) return json({ error: "grading_scheme_required" }, 409);

      let template = await env.DB.prepare(
        "SELECT id FROM assessment_templates WHERE school_id = ? AND academic_session_id = ? AND class_id = ? AND subject_id = ? AND status = 'active' ORDER BY created_at ASC LIMIT 1"
      ).bind(schoolId, scope.academicSessionId, scope.classId, scope.subjectId).first();
      const statements = [];
      let templateId = template?.id;
      if (!templateId) {
        templateId = crypto.randomUUID();
        statements.push(env.DB.prepare(
          "INSERT INTO assessment_templates (id, school_id, name, academic_session_id, class_id, subject_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)"
        ).bind(templateId, schoolId, DEFAULT_TEMPLATE_NAME, scope.academicSessionId, scope.classId, scope.subjectId, now, now));
        DEFAULT_ASSESSMENT_COMPONENTS.forEach((component, index) => statements.push(env.DB.prepare(
          "INSERT INTO assessment_components (id, school_id, assessment_template_id, name, max_score, weight_percent, is_required, sequence_number, created_at) VALUES (?, ?, ?, ?, ?, NULL, 1, ?, ?)"
        ).bind(crypto.randomUUID(), schoolId, templateId, component.name, component.maxScore, index + 1, now)));
      }
      const sheetId = crypto.randomUUID();
      statements.push(
        env.DB.prepare(
          "INSERT INTO result_sheets (id, school_id, academic_session_id, academic_term_id, class_id, class_arm_id, subject_id, assessment_template_id, grading_scheme_id, status, version_number, created_by_membership_id, created_at, updated_at) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', 1, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM result_sheets WHERE school_id = ? AND academic_term_id = ? AND class_id = ? AND subject_id = ? AND COALESCE(class_arm_id, '') = COALESCE(?, '') AND status <> 'archived')"
        ).bind(sheetId, schoolId, scope.academicSessionId, term.id, scope.classId, armId, scope.subjectId, templateId, scheme.id,
          membershipId, now, now, schoolId, term.id, scope.classId, scope.subjectId, armId),
        env.DB.prepare(
          "INSERT INTO result_events (id, school_id, result_sheet_id, actor_membership_id, event_type, from_status, to_status, metadata_json, created_at) SELECT ?, ?, ?, ?, 'created', NULL, 'draft', NULL, ? WHERE EXISTS (SELECT 1 FROM result_sheets WHERE id = ? AND school_id = ?)"
        ).bind(crypto.randomUUID(), schoolId, sheetId, membershipId, now, sheetId, schoolId),
        env.DB.prepare(
          "INSERT INTO audit_logs (id, school_id, actor_membership_id, action, entity_type, entity_id, request_id, metadata_json, created_at) SELECT ?, ?, ?, 'result.sheet_created', 'result_sheet', ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM result_sheets WHERE id = ? AND school_id = ?)"
        ).bind(crypto.randomUUID(), schoolId, membershipId, sheetId, requestId, JSON.stringify({ class_id: scope.classId, subject_id: scope.subjectId }), now, sheetId, schoolId)
      );
      await env.DB.batch(statements);
      const created = await env.DB.prepare("SELECT id, status FROM result_sheets WHERE school_id = ? AND id = ?").bind(schoolId, sheetId).first();
      if (!created) return json({ error: "result_sheet_conflict" }, 409);
      return json({ resultSheet: { id: created.id, status: created.status }, created: true }, 201);
    } catch {
      return json({ error: "result_sheet_unavailable" }, 503);
    }
  }

  if (!itemId) return json({ error: "method_not_allowed" }, 405);

  // ---- Read one sheet: components, learners and saved scores -----------------
  if (method === "GET" && !sub) {
    const result = await accessFor(request, env, auth, schoolId, "results:read", SHEET_READERS);
    if (!result.ok) return result.response;
    try {
      const sheet = await env.DB.prepare(
        "SELECT rs.id, rs.status, rs.version_number, rs.academic_session_id, rs.academic_term_id, rs.class_id, rs.class_arm_id, rs.subject_id, rs.assessment_template_id, c.name AS class_name, sub.name AS subject_name, t.name AS term_name, a.name AS session_name FROM result_sheets rs JOIN classes c ON c.school_id = rs.school_id AND c.id = rs.class_id JOIN subjects sub ON sub.school_id = rs.school_id AND sub.id = rs.subject_id JOIN academic_terms t ON t.school_id = rs.school_id AND t.id = rs.academic_term_id JOIN academic_sessions a ON a.school_id = rs.school_id AND a.id = rs.academic_session_id WHERE rs.school_id = ? AND rs.id = ? LIMIT 1"
      ).bind(schoolId, itemId).first();
      if (!sheet) return json({ error: "result_sheet_not_found" }, 404);
      const scope = { academicSessionId: sheet.academic_session_id, classId: sheet.class_id, classArmId: sheet.class_arm_id, subjectId: sheet.subject_id };
      const authorized = await authorizeScope(env.DB, result.context, schoolId, scope, "results:read");
      if (!authorized.allowed) return json({ error: "result_sheet_not_found" }, 404);
      const [components, learners, scores] = await Promise.all([
        env.DB.prepare("SELECT id, name, max_score, sequence_number FROM assessment_components WHERE school_id = ? AND assessment_template_id = ? ORDER BY sequence_number ASC")
          .bind(schoolId, sheet.assessment_template_id).all(),
        env.DB.prepare(
          "SELECT st.id, st.admission_number, st.first_name, st.middle_name, st.last_name FROM students st JOIN student_enrolments se ON se.school_id = st.school_id AND se.student_id = st.id WHERE st.school_id = ? AND st.status = 'active' AND se.academic_session_id = ? AND se.class_id = ? AND (? IS NULL OR se.class_arm_id = ?) AND se.admission_status IN ('enrolled','promoted','repeated') ORDER BY st.last_name ASC, st.first_name ASC, st.admission_number ASC LIMIT 500"
        ).bind(schoolId, sheet.academic_session_id, sheet.class_id, sheet.class_arm_id, sheet.class_arm_id).all(),
        env.DB.prepare("SELECT student_id, assessment_component_id, score_value, score_status FROM student_scores WHERE school_id = ? AND result_sheet_id = ? LIMIT 5000")
          .bind(schoolId, itemId).all()
      ]);
      return json({
        resultSheet: {
          id: sheet.id, status: sheet.status, version: sheet.version_number,
          session: sheet.session_name, term: sheet.term_name, className: sheet.class_name, subject: sheet.subject_name
        },
        components: (components?.results || []).map((c) => ({ id: c.id, name: c.name, maxScore: c.max_score })),
        learners: (learners?.results || []).map((s) => ({
          id: s.id, admissionNumber: s.admission_number,
          name: [s.first_name, s.middle_name, s.last_name].filter(Boolean).join(" ")
        })),
        scores: (scores?.results || []).map((s) => ({
          studentId: s.student_id, componentId: s.assessment_component_id, status: s.score_status, scoreValue: s.score_value
        }))
      });
    } catch {
      return json({ error: "result_sheet_unavailable" }, 503);
    }
  }

  // ---- Save scores (at most 98 entries per request: D1 batches hold 100 statements)
  if (method === "PUT" && sub === "scores") {
    if (!trustedOrigin(request, env)) return json({ error: "untrusted_origin" }, 403);
    const result = await accessFor(request, env, auth, schoolId, "results:enter_scores", SHEET_READERS);
    if (!result.ok) return result.response;
    const parsed = await readJson(request);
    if (!parsed.ok) return json({ error: parsed.error }, parsed.status);
    if (Object.keys(parsed.value).some((k) => k !== "entries")) return json({ error: "invalid_scores_request" }, 400);
    try {
      const inSchool = await env.DB.prepare("SELECT 1 AS ok FROM result_sheets WHERE school_id = ? AND id = ?").bind(schoolId, itemId).first();
      if (!inSchool) return json({ error: "result_sheet_not_found" }, 404);
      const saved = await saveResultScoreBatch({
        db: env.DB, profileId: result.context.profileId, sheetId: itemId,
        entries: parsed.value.entries, requestId
      });
      if (!saved.ok) return json({ error: saved.error }, saved.status);
      return json({ saved: saved.saved, counts: saved.counts });
    } catch {
      return json({ error: "scores_unavailable" }, 503);
    }
  }

  return json({ error: "method_not_allowed" }, 405);
}
