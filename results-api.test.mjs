import test from "node:test";
import assert from "node:assert/strict";
import { createFixtureDb, callerFor } from "./sqlite-d1-helper.mjs";
import { handleAcademicsApiRequest } from "./academics-api.mjs";
import { handleResultsApiRequest } from "./results-api.mjs";

async function world() {
  const { sqlite, d1 } = createFixtureDb();
  const admin = callerFor(handleAcademicsApiRequest, d1, "u-admin");
  const adminResults = callerFor(handleResultsApiRequest, d1, "u-admin");
  const teacher = callerFor(handleResultsApiRequest, d1, "u-teacher");
  const teacher2 = callerFor(handleResultsApiRequest, d1, "u-teacher2");
  const parent = callerFor(handleResultsApiRequest, d1, "u-parent");
  const setup = await admin("/api/schools/school-a/academic-setup", "POST", {});
  const one = (sql, ...args) => sqlite.prepare(sql).get(...args);
  const sessionId = one("SELECT id FROM academic_sessions WHERE name = ?", setup.body.academicSession).id;
  const termId = one("SELECT id FROM academic_terms WHERE session_id = ? AND sequence_number = 1", sessionId).id;
  const classId = one("SELECT id FROM classes WHERE name = 'Primary 4'").id;
  const otherClassId = one("SELECT id FROM classes WHERE name = 'Primary 5'").id;
  const subjectId = one("SELECT id FROM subjects WHERE code = 'ENG'").id;
  const mathId = one("SELECT id FROM subjects WHERE code = 'MTH'").id;
  // English is offered to Primary 4 this session; Mathematics is not.
  await admin("/api/schools/school-a/class-subjects", "POST", { classId, subjectId, academicSessionId: sessionId });
  // Two learners in Primary 4, one in Primary 5.
  const addStudent = (id, name, cls) => {
    sqlite.prepare("INSERT INTO students (id,school_id,admission_number,first_name,last_name,status,created_at,updated_at) VALUES (?,?,?,?,?,'active','2026-12-01','2026-12-01')")
      .run(id, "school-a", "AD/" + id, name, "Okafor");
    sqlite.prepare("INSERT INTO student_enrolments (id,school_id,student_id,academic_session_id,class_id,admission_status,enrolled_on,created_at) VALUES (?,?,?,?,?,'enrolled','2026-09-10','2026-12-01')")
      .run("e-" + id, "school-a", id, sessionId, cls);
  };
  addStudent("st1", "Ada", classId); addStudent("st2", "Bola", classId); addStudent("st3", "Chika", otherClassId);
  return { sqlite, d1, admin, adminResults, teacher, teacher2, parent, sessionId, termId, classId, subjectId, mathId, one };
}

const open = (w, caller = w.adminResults, extra = {}) => caller("/api/schools/school-a/result-sheets", "POST",
  { academicTermId: w.termId, classId: w.classId, subjectId: w.subjectId, ...extra });

test("setup also creates an active A-F grading scheme with six bands", async () => {
  const w = await world();
  assert.equal(w.one("SELECT count(*) n FROM grading_schemes WHERE status='active'").n, 1);
  assert.equal(w.one("SELECT count(*) n FROM grade_bands").n, 6);
  assert.equal(w.one("SELECT max_score m FROM grade_bands WHERE grade_label='A'").m, 100);
});

test("opening a sheet creates a standard 20/20/60 template once and is idempotent", async () => {
  const w = await world();
  const first = await open(w);
  assert.equal(first.status, 201);
  assert.equal(first.body.created, true);
  const again = await open(w);
  assert.equal(again.status, 200);
  assert.equal(again.body.created, false);
  assert.equal(again.body.resultSheet.id, first.body.resultSheet.id);
  assert.equal(w.one("SELECT count(*) n FROM result_sheets").n, 1);
  assert.equal(w.one("SELECT sum(max_score) s FROM assessment_components").s, 100);
  assert.equal(w.one("SELECT count(*) n FROM audit_logs WHERE action='result.sheet_created'").n, 1);
});

test("a subject not offered to the class cannot get a sheet", async () => {
  const w = await world();
  const res = await open(w, w.adminResults, { subjectId: w.mathId });
  assert.equal(res.status, 409);
  assert.equal(res.body.error, "subject_not_offered_to_class");
});

test("teachers need an assignment; admins assign them; other teachers stay locked out", async () => {
  const w = await world();
  assert.equal((await open(w, w.teacher)).status, 403);
  const assign = await w.adminResults("/api/schools/school-a/teacher-assignments", "POST",
    { membershipId: "m-teacher", academicSessionId: w.sessionId, classId: w.classId, subjectId: w.subjectId });
  assert.equal(assign.status, 201);
  const opened = await open(w, w.teacher);
  assert.equal(opened.status, 201);
  assert.equal((await open(w, w.teacher2)).status, 403);
  const read = await w.teacher2(`/api/schools/school-a/result-sheets/${opened.body.resultSheet.id}`);
  assert.equal(read.status, 404);
  // Only teachers can be assigned, and only inside the school.
  const bad = await w.adminResults("/api/schools/school-a/teacher-assignments", "POST",
    { membershipId: "m-parent", academicSessionId: w.sessionId, classId: w.classId, subjectId: w.subjectId });
  assert.equal(bad.status, 404);
});

test("the sheet lists only enrolled learners with the three components", async () => {
  const w = await world();
  const { body } = await open(w);
  const sheet = await w.adminResults(`/api/schools/school-a/result-sheets/${body.resultSheet.id}`);
  assert.equal(sheet.status, 200);
  assert.deepEqual(sheet.body.components.map((c) => c.maxScore), [20, 20, 60]);
  assert.deepEqual(sheet.body.learners.map((l) => l.id).sort(), ["st1", "st2"]);
  assert.equal(sheet.body.scores.length, 0);
  assert.equal(sheet.body.resultSheet.className, "Primary 4");
});

test("scores save, read back, and invalid scores are refused without partial writes", async () => {
  const w = await world();
  const { body } = await open(w);
  const url = `/api/schools/school-a/result-sheets/${body.resultSheet.id}`;
  const { body: sheet } = await w.adminResults(url);
  const [ca1, ca2, exam] = sheet.components.map((c) => c.id);
  const ok = await w.adminResults(url + "/scores", "PUT", { entries: [
    { studentId: "st1", componentId: ca1, status: "scored", scoreValue: 18 },
    { studentId: "st1", componentId: ca2, status: "scored", scoreValue: 15.5 },
    { studentId: "st1", componentId: exam, status: "scored", scoreValue: 52 },
    { studentId: "st2", componentId: ca1, status: "absent" }
  ] });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.saved, 4);
  const after = await w.adminResults(url);
  assert.equal(after.body.scores.length, 4);
  assert.equal(after.body.scores.find((s) => s.studentId === "st2").status, "absent");

  const tooHigh = await w.adminResults(url + "/scores", "PUT", { entries: [{ studentId: "st1", componentId: ca1, status: "scored", scoreValue: 21 }] });
  assert.equal(tooHigh.status, 400);
  assert.equal(tooHigh.body.error, "score_out_of_range");
  const notEnrolled = await w.adminResults(url + "/scores", "PUT", { entries: [{ studentId: "st3", componentId: ca1, status: "scored", scoreValue: 10 }] });
  assert.equal(notEnrolled.body.error, "student_not_enrolled_in_result_scope");
  const zero = await w.adminResults(url + "/scores", "PUT", { entries: [{ studentId: "st2", componentId: ca2, status: "scored", scoreValue: 0 }] });
  assert.equal(zero.status, 200); // zero is a real score, distinct from missing/absent
  const stillTrue = (await w.adminResults(url)).body.scores.length;
  assert.equal(stillTrue, 5);
  const many = Array.from({ length: 99 }, () => ({ studentId: "st1", componentId: ca1, status: "scored", scoreValue: 1 }));
  assert.equal((await w.adminResults(url + "/scores", "PUT", { entries: many })).body.error, "too_many_entries");
});

test("a submitted sheet is locked against score edits", async () => {
  const w = await world();
  const { body } = await open(w);
  const url = `/api/schools/school-a/result-sheets/${body.resultSheet.id}`;
  w.sqlite.prepare("UPDATE result_sheets SET status='submitted' WHERE id=?").run(body.resultSheet.id);
  const { body: sheet } = await w.adminResults(url);
  const res = await w.adminResults(url + "/scores", "PUT", { entries: [{ studentId: "st1", componentId: sheet.components[0].id, status: "scored", scoreValue: 5 }] });
  assert.equal(res.status, 409);
  assert.equal(res.body.error, "result_sheet_locked");
});

test("parents cannot open or read sheets; bad origins and other schools' ids are refused", async () => {
  const w = await world();
  const { body } = await open(w);
  const url = `/api/schools/school-a/result-sheets/${body.resultSheet.id}`;
  assert.equal((await w.parent(url)).status, 403);
  assert.equal((await open(w, w.parent)).status, 403);
  const bad = await w.adminResults(url + "/scores", "PUT", { entries: [] }, { origin: "https://evil.example" });
  assert.equal(bad.status, 403);
  assert.equal((await w.adminResults(`/api/schools/school-b/result-sheets/${body.resultSheet.id}`)).status, 403);
});

test("requests for other resources fall through", async () => {
  const w = await world();
  assert.equal((await w.adminResults("/api/schools/school-a/classes")).status, null);
});
