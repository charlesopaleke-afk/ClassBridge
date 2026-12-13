import { calculateSubjectResult, calculateTermResult, validateGradeBands, rankTermResults } from "./report-card-engine.mjs";
import { STANDARD_GRADE_BANDS, CLASS_NAMES, ordinal } from "./nigeria-defaults.mjs";

const dashboardDate = document.getElementById("dashboardDate");
if (dashboardDate) {
  dashboardDate.textContent = new Intl.DateTimeFormat("en-NG", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric"
  }).format(new Date()).toUpperCase();
}
const pageContent = document.getElementById("pageContent");
const breadcrumbPage = document.getElementById("breadcrumbPage");
const sidebar = document.getElementById("sidebar");
const toast = document.getElementById("toast");

const pageDetails = {
  staff: ["Staff", "Manage teaching and non-teaching staff.", "♧", "Staff directory is coming next", "The staff module will support profiles, roles, class responsibilities and teacher assignments."],
  classes: ["Classes & subjects", "Set up your school structure and subject offerings.", "▤", "Academic structure is being prepared", "Configure school levels, classes, arms, subjects and class-subject mappings for each academic session."],
  attendance: ["Attendance", "Record and review daily learner attendance.", "◷", "Attendance workspace is coming next", "The attendance module will support class registers, present/absent/late states and daily summaries."],
  assessments: ["Assessments", "Configure tests, examinations and grading rules.", "▧", "Assessment setup is being prepared", "Set assessment components, maximum scores and school-approved grading schemes before score entry begins."],
  results: ["Results", "Track score entry, review, approval and publication.", "▥", "Results workflow is being prepared", "Teachers will enter scores; authorized school leaders will review and approve; school administrators will publish versioned results."],
  reports: ["Reports", "View school summaries and academic reports.", "▨", "Reports centre is coming next", "Generate school-level summaries and, when the result workflow is connected, downloadable learner report cards."],
  settings: ["School settings", "Manage your school profile and academic calendar.", "⚙", "School configuration is coming next", "School identity, academic sessions, terms, grading preferences and access memberships will be managed here."]
};

// Full Nigerian structure (Nursery 1-3, Primary 1-6, JSS 1-3, SSS 1-3); "Primary 4 Blue" stays because the demo roster uses it.
const classOptions = CLASS_NAMES.map(name => name === "Primary 4" ? "Primary 4 Blue" : name + " A");
let students = [
  { id: "s1", admission: "GS-2026-0241", first: "Amara", middle: "", last: "Okafor", className: "Primary 4 Blue", status: "active", dob: "2016-04-12" },
  { id: "s2", admission: "GS-2026-0242", first: "Daniel", middle: "Tunde", last: "Adeyemi", className: "JSS 2 A", status: "active", dob: "2012-09-03" },
  { id: "s3", admission: "GS-2026-0243", first: "Zainab", middle: "", last: "Bello", className: "Primary 3 A", status: "active", dob: "2017-01-22" },
  { id: "s4", admission: "GS-2026-0244", first: "Chinedu", middle: "Emeka", last: "Nwosu", className: "SSS 1 A", status: "active", dob: "2009-11-18" },
  { id: "s5", admission: "GS-2026-0245", first: "Mariam", middle: "", last: "Ibrahim", className: "Primary 5 A", status: "active", dob: "2015-07-08" },
  { id: "s6", admission: "GS-2026-0246", first: "Tomiwa", middle: "Grace", last: "Ojo", className: "Nursery 2 A", status: "withdrawn", dob: "2020-02-14" },
  { id: "s7", admission: "GS-2026-0247", first: "Samuel", middle: "", last: "Eze", className: "JSS 1 A", status: "active", dob: "2013-06-29" },
  { id: "s8", admission: "GS-2026-0248", first: "Fatima", middle: "Aisha", last: "Yusuf", className: "Primary 1 A", status: "graduated", dob: "2018-12-05" }
];
let studentFilter = { query: "", className: "all", status: "all" };
let studentAttendanceFilter = "all";
const selectedStudentIds = new Set();

function notify(message) {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(notify.timer);
  notify.timer = setTimeout(() => toast.classList.remove("show"), 2600);
}

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

function studentName(student) {
  return [student.first, student.middle, student.last].filter(Boolean).join(" ");
}

function studentInitials(student) {
  return (student.first[0] + student.last[0]).toUpperCase();
}

function statusLabel(status) {
  return ({ active: "Active", withdrawn: "Withdrawn", graduated: "Graduated", transferred: "Transferred", archived: "Archived" })[status] || status;
}

function exportVisibleStudents() {
  const query = studentFilter.query.trim().toLowerCase();
  const visible = students.filter(student => {
    const matchesQuery = !query || [studentName(student), student.admission, student.className].join(" ").toLowerCase().includes(query);
    const matchesClass = studentFilter.className === "all" || student.className === studentFilter.className;
    const matchesStatus = studentFilter.status === "all" || student.status === studentFilter.status;
    const attendance = studentAttendanceSummary(student.id);
    const matchesAttendance = studentAttendanceFilter === "all"
      || (studentAttendanceFilter === "no-records" && attendance.marked === 0)
      || (studentAttendanceFilter === "below-75" && attendance.marked > 0 && attendance.rate < 75)
      || (studentAttendanceFilter === "below-90" && attendance.marked > 0 && attendance.rate < 90);
    return matchesQuery && matchesClass && matchesStatus && matchesAttendance;
  });
  const fields = ["Student name", "Admission number", "Class / arm", "Status", "Date of birth"];
  const csvCell = value => '"' + String(value ?? "").replace(/"/g, '""') + '"';
  const rows = visible.map(student => [studentName(student), student.admission, student.className, statusLabel(student.status), student.dob || ""]);
  const csv = [fields, ...rows].map(row => row.map(csvCell).join(",")).join("\r\n");
  const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "classbridge-students.csv";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
  notify(`Exported ${visible.length} student record${visible.length === 1 ? "" : "s"}`);
}

function renderStudentRows() {
  const query = studentFilter.query.trim().toLowerCase();
  const visible = students.filter(student => {
    const matchesQuery = !query || [studentName(student), student.admission, student.className].join(" ").toLowerCase().includes(query);
    const matchesClass = studentFilter.className === "all" || student.className === studentFilter.className;
    const matchesStatus = studentFilter.status === "all" || student.status === studentFilter.status;
    const attendance = studentAttendanceSummary(student.id);
    const matchesAttendance = studentAttendanceFilter === "all"
      || (studentAttendanceFilter === "no-records" && attendance.marked === 0)
      || (studentAttendanceFilter === "below-75" && attendance.marked > 0 && attendance.rate < 75)
      || (studentAttendanceFilter === "below-90" && attendance.marked > 0 && attendance.rate < 90);
    return matchesQuery && matchesClass && matchesStatus && matchesAttendance;
  });
  const body = document.getElementById("studentRows");
  const count = document.getElementById("studentCount");
  const empty = document.getElementById("studentEmpty");
  if (!body) return;
  count.textContent = `Showing ${visible.length} of ${students.length} demo records`;
  const selectionBar = document.getElementById("studentBulkActions");
  const selectedCount = document.getElementById("selectedStudentCount");
  const selectAll = document.getElementById("selectAllVisibleStudents");
  const visibleSelected = visible.filter(student => selectedStudentIds.has(student.id)).length;
  if (selectionBar) selectionBar.hidden = selectedStudentIds.size === 0;
  if (selectedCount) selectedCount.textContent = `${selectedStudentIds.size} selected`;
  if (selectAll) {
    selectAll.checked = visible.length > 0 && visibleSelected === visible.length;
    selectAll.indeterminate = visibleSelected > 0 && visibleSelected < visible.length;
    selectAll.disabled = visible.length === 0;
  }
  body.innerHTML = visible.map(student => `
    <tr class="${selectedStudentIds.has(student.id) ? "student-row-selected" : ""}">
      <td><div class="student-identity"><input class="student-select-checkbox" type="checkbox" data-select-student-id="${escapeHTML(student.id)}" aria-label="Select ${escapeHTML(studentName(student))}" ${selectedStudentIds.has(student.id) ? "checked" : ""}><span class="student-avatar">${escapeHTML(studentInitials(student))}</span><span><strong>${escapeHTML(studentName(student))}</strong><small>${escapeHTML(student.admission)}</small></span></div></td>
      <td>${escapeHTML(student.className)}</td>
      <td>${(() => { const attendance = studentAttendanceSummary(student.id); return attendance.marked ? `<span class="student-attendance-indicator ${attendance.rate < 75 ? "is-low" : attendance.rate < 90 ? "is-watch" : "is-good"}"><strong>${attendance.rate}%</strong><small>${attendance.marked} marked</small></span>` : '<span class="student-attendance-indicator is-empty"><strong>—</strong><small>No records</small></span>'; })()}</td>
      <td><span class="status-pill status-${escapeHTML(student.status)}">${escapeHTML(statusLabel(student.status))}</span></td>
      <td>${student.dob ? escapeHTML(new Date(student.dob + "T00:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })) : "—"}</td>
      <td><button class="row-action" type="button" data-student-id="${escapeHTML(student.id)}" aria-label="View ${escapeHTML(studentName(student))}">View</button></td>
    </tr>`).join("");
  empty.hidden = visible.length > 0;
  document.getElementById("studentTableWrap").hidden = visible.length === 0;
}

function studentAttendanceSummary(studentId) {
  const records = attendanceRecords.filter(record => record.studentId === studentId)
    .sort((a, b) => b.date.localeCompare(a.date));
  const counts = { present: 0, absent: 0, late: 0, excused: 0 };
  records.forEach(record => { if (Object.hasOwn(counts, record.status)) counts[record.status]++; });
  const marked = records.length;
  return { records, counts, marked, rate: marked ? Math.round((counts.present + counts.late) / marked * 100) : 0 };
}

function renderStudentAttendanceProfile(studentId) {
  const summary = studentAttendanceSummary(studentId);
  document.getElementById("profileAttendanceMarked").textContent = summary.marked;
  document.getElementById("profileAttendanceRate").textContent = summary.marked ? summary.rate + "%" : "—";
  document.getElementById("profileAttendancePresent").textContent = summary.counts.present;
  document.getElementById("profileAttendanceAbsent").textContent = summary.counts.absent;
  document.getElementById("profileAttendanceLate").textContent = summary.counts.late;
  document.getElementById("profileAttendanceExcused").textContent = summary.counts.excused;
  const body = document.getElementById("profileAttendanceRows");
  body.innerHTML = summary.records.map(record => {
    const date = new Date(record.date + "T00:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
    const label = record.status.charAt(0).toUpperCase() + record.status.slice(1);
    return `<tr><td>${escapeHTML(date)}</td><td>${escapeHTML(record.className)}</td><td><span class="attendance-profile-status status-${escapeHTML(record.status)}">${escapeHTML(label)}</span></td></tr>`;
  }).join("") || '<tr><td colspan="3" class="attendance-profile-empty">No attendance has been recorded for this learner in this demo session.</td></tr>';
}

function openStudentDialog() {
  const promotionDialog = document.getElementById("promotionDialog");
  const promotionSource = document.getElementById("promotionSource");
  const promotionTarget = document.getElementById("promotionTarget");
  const promotionPreview = document.getElementById("promotionPreview");
  const promotionButton = document.getElementById("confirmPromotion");
  const promotionError = document.getElementById("promotionError");
  function updatePromotionPreview() {
    const source = promotionSource.value, target = promotionTarget.value;
    const eligible = students.filter(student => student.className === source && student.status === "active");
    promotionPreview.textContent = source ? `${eligible.length} active learner(s) eligible to move from ${source} to ${target || "the selected next class"}.` : "Choose a current class to preview eligible active learners.";
    promotionButton.disabled = !source || !target || source === target || eligible.length === 0;
    promotionError.hidden = true;
  }
  document.getElementById("openPromotionButton").addEventListener("click", () => {
    document.getElementById("promotionForm").reset();
    promotionButton.disabled = true;
    promotionPreview.textContent = "Choose a current class to preview eligible active learners.";
    promotionError.hidden = true;
    promotionDialog.showModal();
  });
  document.getElementById("closePromotionDialog").addEventListener("click", () => promotionDialog.close());
  document.getElementById("cancelPromotion").addEventListener("click", () => promotionDialog.close());
  promotionSource.addEventListener("change", updatePromotionPreview);
  promotionTarget.addEventListener("change", updatePromotionPreview);
  document.getElementById("promotionForm").addEventListener("submit", event => {
    event.preventDefault();
    const source = promotionSource.value, target = promotionTarget.value;
    const eligible = students.filter(student => student.className === source && student.status === "active");
    if (!source || !target || source === target || eligible.length === 0) {
      promotionError.textContent = "Choose two different classes and ensure the current class has active learners.";
      promotionError.hidden = false;
      return;
    }
    if (!window.confirm(`Promote ${eligible.length} active learner(s) from ${source} to ${target}? This changes their class placement in this demo session.`)) return;
    eligible.forEach(student => { student.className = target; });
    promotionDialog.close();
    renderStudentRows();
    notify(`${eligible.length} learner(s) moved to ${target} in this demo session only.`);
  });
  const profileDialog = document.getElementById("studentProfileDialog");
  document.getElementById("closeProfileDialog").addEventListener("click", () => profileDialog.close());
  document.getElementById("closeProfileDialogBottom").addEventListener("click", () => profileDialog.close());
  document.getElementById("saveProfileChanges").addEventListener("click", event => {
    const student = students.find(item => item.id === event.currentTarget.dataset.studentId);
    if (!student) return;
    student.className = document.getElementById("profileClassEdit").value;
    student.status = document.getElementById("profileStatusEdit").value;
    document.getElementById("profileClass").textContent = student.className;
    document.getElementById("profileStatus").textContent = statusLabel(student.status);
    profileDialog.close();
    renderStudentRows();
    notify("Student profile updated in this demo session only.");
  });
  const dialog = document.getElementById("studentDialog");
  document.getElementById("studentForm").reset();
  const usedNumbers = students.map(student => /^GS-2026-(\d+)$/i.exec(student.admission)?.[1]).filter(Boolean).map(Number);
  const nextNumber = String(Math.max(240, ...usedNumbers) + 1).padStart(4, "0");
  document.getElementById("admissionNumber").value = `GS-2026-${nextNumber}`;
  document.getElementById("studentFormError").hidden = true;
  dialog.showModal();
  document.getElementById("firstName").focus();
}

function renderStudents() {
  pageContent.innerHTML = `
    <div class="page-heading">
      <div><p class="eyebrow">GREENFIELD SCHOOL · DEMO WORKSPACE</p><h1>Students</h1><p class="subheading">Manage learner profiles, admission details and class placement.</p></div>
      <div class="student-page-actions"><button class="secondary-button" id="exportStudentsButton" type="button">↓ Export CSV</button><button class="secondary-button" id="openPromotionButton" type="button">⇧ Promote learners</button><button class="primary-button" id="addStudentButton">＋ <span>Register student</span></button></div>
    </div>
    <div class="notice"><span class="notice-symbol">i</span><span><strong>Demo workspace</strong> — these are synthetic records. New entries stay in this browser session only; nothing is saved to ClassBridge D1 or a live school account.</span></div>
    <div class="student-summary-grid">
      <article class="student-summary-card"><span>Total demo records</span><strong id="totalStudentCount">${students.length}</strong><small>Across all sample classes</small></article>
      <article class="student-summary-card"><span>Active learners</span><strong>${students.filter(s => s.status === "active").length}</strong><small>Sample active enrolments</small></article>
      <article class="student-summary-card"><span>Classes represented</span><strong>${new Set(students.map(s => s.className)).size}</strong><small>In this preview register</small></article>
    </div>
    <section class="panel student-register-panel">
      <div class="student-register-heading"><div><h2>Student register</h2><p id="studentCount">Showing all demo records</p></div><span class="updated-label"><span></span> Preview data</span></div>
      <div class="student-filters">
        <label class="student-search"><span>⌕</span><input id="studentSearch" type="search" placeholder="Search name, admission no. or class" autocomplete="off"></label>
        <label class="filter-label"><span>Class</span><select id="classFilter"><option value="all">All classes</option>${classOptions.map(name => `<option value="${escapeHTML(name)}">${escapeHTML(name)}</option>`).join("")}</select></label>
        <label class="filter-label"><span>Status</span><select id="statusFilter"><option value="all">All statuses</option><option value="active">Active</option><option value="withdrawn">Withdrawn</option><option value="graduated">Graduated</option><option value="transferred">Transferred</option><option value="archived">Archived</option></select></label><label class="filter-label"><span>Attendance</span><select id="studentAttendanceFilter"><option value="all">All attendance</option><option value="below-75">Below 75%</option><option value="below-90">Below 90%</option><option value="no-records">No records</option></select></label>
      </div>
      <div class="student-bulk-actions" id="studentBulkActions" hidden><span id="selectedStudentCount">0 selected</span><button type="button" class="secondary-button" id="archiveSelectedStudents">Archive selected</button><button type="button" class="text-button" id="clearStudentSelection">Clear selection</button><small>Applies to selected visible records in this demo session.</small></div>
      <div class="table-scroll" id="studentTableWrap"><table class="student-table"><thead><tr><th><input id="selectAllVisibleStudents" type="checkbox" aria-label="Select all visible students"></th><th>Student</th><th>Class / arm</th><th>Attendance</th><th>Status</th><th>Date of birth</th><th></th></tr></thead><tbody id="studentRows"></tbody></table></div>
      <div class="student-empty" id="studentEmpty" hidden><span>⌕</span><strong>No matching students</strong><p>Try another search term or clear your filters.</p><button type="button" class="text-button" id="clearStudentFilters">Clear filters</button></div>
    </section>
    <footer class="page-footer"><span>© 2026 ClassBridge</span><span>Built for better school administration <b>•</b> Nigeria</span></footer>
    <dialog class="student-dialog" id="studentDialog" aria-labelledby="studentDialogTitle">
      <form id="studentForm" class="student-form">
        <div class="dialog-heading"><div><p class="eyebrow">STUDENT ENROLMENT</p><h2 id="studentDialogTitle">Register a student</h2><p>Enter the learner's basic admission details.</p></div><button type="button" class="dialog-close" id="closeStudentDialog" aria-label="Close dialog">×</button></div>
        <div class="form-grid">
          <label class="form-field"><span>First name <b>*</b></span><input id="firstName" name="firstName" required maxlength="80" autocomplete="given-name" placeholder="e.g. Ada"></label>
          <label class="form-field"><span>Last name <b>*</b></span><input id="lastName" name="lastName" required maxlength="80" autocomplete="family-name" placeholder="e.g. Okafor"></label>
          <label class="form-field"><span>Middle name</span><input id="middleName" name="middleName" maxlength="80" autocomplete="additional-name" placeholder="Optional"></label>
          <label class="form-field"><span>Admission number <b>*</b></span><input id="admissionNumber" name="admissionNumber" required maxlength="40" placeholder="GS-2026-0249"></label>
          <label class="form-field"><span>Class / arm <b>*</b></span><select id="studentClass" name="studentClass" required><option value="">Select class</option>${classOptions.map(name => `<option value="${escapeHTML(name)}">${escapeHTML(name)}</option>`).join("")}</select></label>
          <label class="form-field"><span>Date of birth</span><input id="dateOfBirth" name="dateOfBirth" type="date" max="${new Date().toISOString().slice(0,10)}"></label>
        </div>
        <p class="form-note">Parent or guardian access is set up separately through a verified invitation. Do not enter another person's contact details in this form.</p>
        <p class="form-error" id="studentFormError" role="alert" hidden></p>
        <div class="dialog-actions"><button type="button" class="secondary-button" id="cancelStudentDialog">Cancel</button><button type="submit" class="primary-button">Add student</button></div>
      </form>
    </dialog>
    <dialog class="student-dialog" id="promotionDialog" aria-labelledby="promotionTitle">
      <form class="student-form" id="promotionForm">
        <div class="dialog-heading"><div><p class="eyebrow">ACADEMIC PROGRESSION</p><h2 id="promotionTitle">Promote learners</h2><p>Move active learners from one class to another.</p></div><button type="button" class="dialog-close" id="closePromotionDialog" aria-label="Close promotion">×</button></div>
        <div class="form-grid">
          <label class="form-field"><span>Current class</span><select id="promotionSource" required><option value="">Choose current class</option>${classOptions.map(name => `<option value="${escapeHTML(name)}">${escapeHTML(name)}</option>`).join("")}</select></label>
          <label class="form-field"><span>Next class</span><select id="promotionTarget" required><option value="">Choose next class</option>${classOptions.map(name => `<option value="${escapeHTML(name)}">${escapeHTML(name)}</option>`).join("")}</select></label>
        </div>
        <div class="promotion-preview" id="promotionPreview" aria-live="polite">Choose a current class to preview eligible active learners.</div>
        <p class="form-note">Only active learners are included. This demo updates class placement in this browser session only; no permanent academic history is created and D1 is not updated.</p>
        <p class="form-error" id="promotionError" role="alert" hidden></p>
        <div class="dialog-actions"><button type="button" class="secondary-button" id="cancelPromotion">Cancel</button><button type="submit" class="primary-button" id="confirmPromotion" disabled>Promote learners</button></div>
      </form>
    </dialog>
    <dialog class="student-dialog" id="studentProfileDialog" aria-labelledby="profileName">
      <div class="student-form"><div class="dialog-heading"><div><p class="eyebrow">LEARNER PROFILE</p><h2 id="profileName">Student</h2><p id="profileAdmission"></p></div><button type="button" class="dialog-close" id="closeProfileDialog" aria-label="Close profile">×</button></div>
        <div class="student-profile-grid"><div><span>Date of birth</span><strong id="profileDob"></strong></div><div><span>Current class</span><strong id="profileClass"></strong></div><div><span>Enrolment status</span><strong id="profileStatus"></strong></div></div>
        <section class="profile-attendance-section"><div class="profile-attendance-heading"><div><h3>Attendance overview</h3><p>Recorded entries for this learner</p></div><span class="profile-demo-tag">Demo session</span></div>
          <div class="profile-attendance-summary"><div><span>Marked days</span><strong id="profileAttendanceMarked">0</strong></div><div><span>Attendance rate</span><strong id="profileAttendanceRate">—</strong></div><div><span>Present</span><strong id="profileAttendancePresent">0</strong></div><div><span>Absent</span><strong id="profileAttendanceAbsent">0</strong></div><div><span>Late</span><strong id="profileAttendanceLate">0</strong></div><div><span>Excused</span><strong id="profileAttendanceExcused">0</strong></div></div>
          <div class="profile-attendance-history"><h4>Attendance history</h4><div class="table-scroll"><table class="attendance-profile-table"><thead><tr><th>Date</th><th>Class</th><th>Status</th></tr></thead><tbody id="profileAttendanceRows"></tbody></table></div></div>
          <p class="profile-attendance-note">Attendance rate counts Present and Late as attended. This history is temporary demo-session data and is not saved to ClassBridge D1.</p>
        </section>
        <div class="student-profile-edit"><label class="form-field"><span>Class / arm</span><select id="profileClassEdit">${classOptions.map(name => `<option value="${escapeHTML(name)}">${escapeHTML(name)}</option>`).join("")}</select></label><label class="form-field"><span>Status</span><select id="profileStatusEdit"><option value="active">Active</option><option value="withdrawn">Withdrawn</option><option value="graduated">Graduated</option><option value="transferred">Transferred</option><option value="archived">Archived</option></select></label></div>
        <p class="form-note">Changes are stored in this browser session only, not in the school database.</p><div class="dialog-actions"><button type="button" class="secondary-button" id="closeProfileDialogBottom">Close</button><button type="button" class="primary-button" id="saveProfileChanges">Save changes</button></div>
      </div>
    </dialog>`;
  studentFilter = { query: "", className: "all", status: "all" };
  studentAttendanceFilter = "all";
  renderStudentRows();
  document.getElementById("addStudentButton").addEventListener("click", openStudentDialog);
  document.getElementById("exportStudentsButton").addEventListener("click", exportVisibleStudents);
  document.getElementById("studentSearch").addEventListener("input", event => {
    selectedStudentIds.clear();
    studentFilter.query = event.target.value;
    renderStudentRows();
  });
  document.getElementById("classFilter").addEventListener("change", event => {
    selectedStudentIds.clear();
    studentFilter.className = event.target.value;
    renderStudentRows();
  });
  document.getElementById("statusFilter").addEventListener("change", event => {
    selectedStudentIds.clear();
    studentFilter.status = event.target.value;
    renderStudentRows();
  });
  document.getElementById("studentAttendanceFilter").addEventListener("change", event => {
    selectedStudentIds.clear();
    studentAttendanceFilter = event.target.value;
    renderStudentRows();
  });
  document.getElementById("clearStudentFilters").addEventListener("click", () => {
    selectedStudentIds.clear();
    studentFilter = { query: "", className: "all", status: "all" };
    document.getElementById("studentSearch").value = "";
    document.getElementById("classFilter").value = "all";
    document.getElementById("statusFilter").value = "all";
    document.getElementById("studentAttendanceFilter").value = "all";
    studentAttendanceFilter = "all";
    renderStudentRows();
  });
  document.getElementById("selectAllVisibleStudents").addEventListener("change", event => {
    const query = studentFilter.query.trim().toLowerCase();
    students.filter(student => {
      const matchesQuery = !query || [studentName(student), student.admission, student.className].join(" ").toLowerCase().includes(query);
      const attendance = studentAttendanceSummary(student.id);
      const matchesAttendance = studentAttendanceFilter === "all"
        || (studentAttendanceFilter === "no-records" && attendance.marked === 0)
        || (studentAttendanceFilter === "below-75" && attendance.marked > 0 && attendance.rate < 75)
        || (studentAttendanceFilter === "below-90" && attendance.marked > 0 && attendance.rate < 90);
      return matchesQuery && (studentFilter.className === "all" || student.className === studentFilter.className) && (studentFilter.status === "all" || student.status === studentFilter.status) && matchesAttendance;
    }).forEach(student => event.target.checked ? selectedStudentIds.add(student.id) : selectedStudentIds.delete(student.id));
    renderStudentRows();
  });
  document.getElementById("studentRows").addEventListener("change", event => {
    const checkbox = event.target.closest("[data-select-student-id]");
    if (!checkbox) return;
    if (checkbox.checked) selectedStudentIds.add(checkbox.dataset.selectStudentId);
    else selectedStudentIds.delete(checkbox.dataset.selectStudentId);
    renderStudentRows();
  });
  document.getElementById("clearStudentSelection").addEventListener("click", () => {
    selectedStudentIds.clear();
    renderStudentRows();
  });
  document.getElementById("archiveSelectedStudents").addEventListener("click", () => {
    const selected = students.filter(student => selectedStudentIds.has(student.id));
    if (!selected.length) return;
    if (!window.confirm(`Archive ${selected.length} selected student record(s)? This is a demo-session change only and can be reversed from each student profile.`)) return;
    selected.forEach(student => { student.status = "archived"; });
    selectedStudentIds.clear();
    renderStudentRows();
    notify(`${selected.length} student record(s) archived in this demo session only.`);
  });
  document.getElementById("studentRows").addEventListener("click", event => {
    const button = event.target.closest("[data-student-id]");
    if (!button) return;
    const student = students.find(item => item.id === button.dataset.studentId);
    if (student) {
      const profile = document.getElementById("studentProfileDialog");
      document.getElementById("profileName").textContent = studentName(student);
      document.getElementById("profileAdmission").textContent = student.admission;
      document.getElementById("profileClass").textContent = student.className;
      document.getElementById("profileStatus").textContent = statusLabel(student.status);
      document.getElementById("profileDob").textContent = student.dob || "Not provided";
      document.getElementById("profileClassEdit").value = student.className;
      document.getElementById("profileStatusEdit").value = student.status;
      document.getElementById("saveProfileChanges").dataset.studentId = student.id;
      renderStudentAttendanceProfile(student.id);
      profile.showModal();
    }
  });
  const dialog = document.getElementById("studentDialog");
  document.getElementById("closeStudentDialog").addEventListener("click", () => dialog.close());
  document.getElementById("cancelStudentDialog").addEventListener("click", () => dialog.close());
  document.getElementById("studentForm").addEventListener("submit", event => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    const admissionInput = document.getElementById("admissionNumber");
    const admission = admissionInput.value.trim().toUpperCase();
    admissionInput.value = admission;
    const error = document.getElementById("studentFormError");
    const first = document.getElementById("firstName").value.trim();
    const middle = document.getElementById("middleName").value.trim();
    const last = document.getElementById("lastName").value.trim();
    const className = document.getElementById("studentClass").value;
    const dob = document.getElementById("dateOfBirth").value;
    if (!first || !last || !admission || !className) {
      error.textContent = "Complete the first name, last name, admission number and class fields.";
      error.hidden = false;
      return;
    }
    if (!/^[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(admission)) {
      error.textContent = "Use letters and numbers in the admission number, with hyphens between sections (for example GS-2026-0249).";
      error.hidden = false;
      admissionInput.focus();
      return;
    }
    if (students.some(item => item.admission.trim().toUpperCase() === admission)) {
      error.textContent = "That admission number is already in use in this demo register.";
      error.hidden = false;
      admissionInput.focus();
      admissionInput.select();
      return;
    }
    if (dob && (!/^\\d{4}-\\d{2}-\\d{2}$/.test(dob) || Number.isNaN(Date.parse(dob)) || dob > new Date().toISOString().slice(0, 10))) {
      error.textContent = "Enter a valid date of birth that is not in the future.";
      error.hidden = false;
      document.getElementById("dateOfBirth").focus();
      return;
    }
    students.unshift({
      id: `demo-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,
      admission,
      first,
      middle,
      last,
      className,
      status: "active",
      dob
    });
    form.reset();
    error.hidden = true;
    dialog.close();
    document.getElementById("totalStudentCount").textContent = students.length;
    renderStudentRows();
    notify("Student added to this demo session. It has not been saved to the school database.");
  });
}


const demoClasses = [
  { id:"c1", level:"Nursery", name:"Nursery 1", arm:"A", capacity:25, teacher:"Mrs. Adebayo" },
  { id:"c2", level:"Nursery", name:"Nursery 2", arm:"A", capacity:25, teacher:"Mrs. Okoro" },
  { id:"c3", level:"Primary", name:"Primary 1", arm:"A", capacity:30, teacher:"Mr. Bello" },
  { id:"c4", level:"Primary", name:"Primary 3", arm:"A", capacity:30, teacher:"Mrs. Eze" },
  { id:"c5", level:"Primary", name:"Primary 4", arm:"Blue", capacity:30, teacher:"Mr. Yusuf" },
  { id:"c6", level:"JSS", name:"JSS 2", arm:"A", capacity:35, teacher:"Mrs. James" },
  { id:"c7", level:"SSS", name:"SSS 1", arm:"A", capacity:35, teacher:"Mr. Musa" }
];
const demoSubjects = [
  { id:"sub1", code:"ENG", name:"English Language", level:"All levels" },
  { id:"sub2", code:"MTH", name:"Mathematics", level:"All levels" },
  { id:"sub3", code:"BSC", name:"Basic Science", level:"Primary – JSS" },
  { id:"sub4", code:"BST", name:"Basic Technology", level:"JSS" },
  { id:"sub5", code:"CIV", name:"Civic Education", level:"Primary – SSS" },
  { id:"sub6", code:"BIO", name:"Biology", level:"SSS" },
  { id:"sub7", code:"LIT", name:"Literature in English", level:"SSS" }
];
const demoAssignments = [
  { id:"a0", classId:"c1", subjectId:"sub1", session:"2026/2027" },
  { id:"a0b", classId:"c1", subjectId:"sub2", session:"2026/2027" },
  { id:"a0c", classId:"c3", subjectId:"sub1", session:"2026/2027" },
  { id:"a0d", classId:"c3", subjectId:"sub2", session:"2026/2027" },
  { id:"a1", classId:"c5", subjectId:"sub1", session:"2026/2027" },
  { id:"a2", classId:"c5", subjectId:"sub2", session:"2026/2027" },
  { id:"a3", classId:"c6", subjectId:"sub4", session:"2026/2027" },
  { id:"a4", classId:"c7", subjectId:"sub6", session:"2026/2027" }
];
let academicSession = "2026/2027";

function renderClasses() {
  const levelCount = new Set(demoClasses.map(item => item.level)).size;
  const assignmentRows = demoAssignments.filter(item => item.session === academicSession);
  const classRows = demoClasses.map(item => `<tr><td><strong>${escapeHTML(item.name)} ${escapeHTML(item.arm)}</strong><small>${escapeHTML(item.level)}</small></td><td>${escapeHTML(item.teacher)}</td><td>${item.capacity}</td><td><span class="status-pill status-active">Active</span></td></tr>`).join("");
  const subjectRows = demoSubjects.map(item => `<tr><td><strong>${escapeHTML(item.name)}</strong><small>${escapeHTML(item.code)}</small></td><td>${escapeHTML(item.level)}</td><td><span class="status-pill status-active">Available</span></td></tr>`).join("");
  const mappingRows = assignmentRows.map(item => {
    const cls = demoClasses.find(c => c.id === item.classId);
    const subject = demoSubjects.find(s => s.id === item.subjectId);
    const assignedTeacher = demoStaff.find(person => person.id === item.teacherId);
    return cls && subject ? `<tr><td>${escapeHTML(cls.name)} ${escapeHTML(cls.arm)}</td><td>${escapeHTML(subject.name)}</td><td>${escapeHTML(assignedTeacher?.name || "Not assigned")}</td><td>${escapeHTML(item.session)}</td></tr>` : "";
  }).join("");
  pageContent.innerHTML = `
    <div class="page-heading"><div><p class="eyebrow">GREENFIELD SCHOOL · DEMO WORKSPACE</p><h1>Classes & Subjects</h1><p class="subheading">Organise school levels, class arms and the subjects taught in each session.</p></div><span class="updated-label"><span></span> Preview data</span></div>
    <div class="notice"><span class="notice-symbol">i</span><span><strong>Demo workspace</strong> — changes below are held in this browser session only. They are not saved to ClassBridge D1 or a live school account.</span></div>
    <div class="student-summary-grid academic-summary">
      <article class="student-summary-card"><span>School levels</span><strong>${levelCount}</strong><small>Nursery to senior secondary</small></article>
      <article class="student-summary-card"><span>Classes / arms</span><strong id="academicClassCount">${demoClasses.length}</strong><small>Configured in this preview</small></article>
      <article class="student-summary-card"><span>Subjects</span><strong id="academicSubjectCount">${demoSubjects.length}</strong><small>In the sample catalogue</small></article>
    </div>
    <section class="panel academic-panel">
      <div class="academic-section-head"><div><h2>Class and arm directory</h2><p>Define each teaching group within a school level.</p></div><button class="primary-button" id="addClassButton">＋ Add class</button></div>
      <div class="table-scroll"><table class="student-table academic-table"><thead><tr><th>Class / arm</th><th>Class teacher (demo)</th><th>Capacity</th><th>Status</th></tr></thead><tbody id="academicClassRows">${classRows}</tbody></table></div>
    </section>
    <section class="panel academic-panel">
      <div class="academic-section-head"><div><h2>Subject catalogue</h2><p>Maintain reusable subject definitions for your school.</p></div><button class="secondary-button" id="addSubjectButton">＋ Add subject</button></div>
      <div class="table-scroll"><table class="student-table academic-table"><thead><tr><th>Subject</th><th>Applicable level</th><th>Status</th></tr></thead><tbody id="academicSubjectRows">${subjectRows}</tbody></table></div>
    </section>
    <section class="panel academic-panel">
      <div class="academic-section-head mapping-heading"><div><h2>Class-subject assignments</h2><p>Subjects offered by each class in an academic session.</p></div><label class="filter-label"><span>Academic session</span><select id="academicSession"><option>2026/2027</option><option>2025/2026</option><option>2024/2025</option></select></label></div>
      <form class="assignment-form" id="assignmentForm">
        <label class="form-field"><span>Class / arm <b>*</b></span><select id="assignmentClass" required><option value="">Select class</option>${demoClasses.map(c=>`<option value="${c.id}">${escapeHTML(c.name)} ${escapeHTML(c.arm)}</option>`).join("")}</select></label>
        <label class="form-field"><span>Subject <b>*</b></span><select id="assignmentSubject" required><option value="">Select subject</option>${demoSubjects.map(s=>`<option value="${s.id}">${escapeHTML(s.name)}</option>`).join("")}</select></label>
        <label class="form-field"><span>Subject teacher</span><select id="assignmentTeacher"><option value="">Not assigned</option>${demoStaff.filter(person=>person.status==="active" && person.employment==="Teaching").map(person=>`<option value="${person.id}">${escapeHTML(person.name)}</option>`).join("")}</select></label>
        <button class="primary-button" type="submit">＋ Assign subject</button>
      </form>
      <div class="table-scroll"><table class="student-table academic-table"><thead><tr><th>Class / arm</th><th>Subject</th><th>Subject teacher</th><th>Session</th></tr></thead><tbody id="academicMappingRows">${mappingRows || '<tr><td colspan="4">No subject assignments for this session yet.</td></tr>'}</tbody></table></div>
    </section>
    <footer class="page-footer"><span>© 2026 ClassBridge</span><span>Built for better school administration <b>•</b> Nigeria</span></footer>
    <dialog class="student-dialog" id="classDialog"><form class="student-form" id="classForm"><div class="dialog-heading"><div><p class="eyebrow">ACADEMIC STRUCTURE</p><h2>Add a class / arm</h2><p>Create a teaching group under a school level.</p></div><button type="button" class="dialog-close" data-close-dialog="classDialog">×</button></div><div class="form-grid">
      <label class="form-field"><span>School level <b>*</b></span><select id="newClassLevel" required><option value="">Select level</option><option>Nursery</option><option>Primary</option><option>JSS</option><option>SSS</option></select></label>
      <label class="form-field"><span>Class name <b>*</b></span><input id="newClassName" required maxlength="40" placeholder="e.g. Primary 2"></label>
      <label class="form-field"><span>Arm <b>*</b></span><input id="newClassArm" required maxlength="20" placeholder="e.g. A or Gold"></label>
      <label class="form-field"><span>Capacity</span><input id="newClassCapacity" type="number" min="1" max="200" value="30"></label>
    </div><p class="form-error" id="classFormError" role="alert" hidden></p><div class="dialog-actions"><button type="button" class="secondary-button" data-close-dialog="classDialog">Cancel</button><button type="submit" class="primary-button">Add class</button></div></form></dialog>
    <dialog class="student-dialog" id="subjectDialog"><form class="student-form" id="subjectForm"><div class="dialog-heading"><div><p class="eyebrow">SUBJECT CATALOGUE</p><h2>Add a subject</h2><p>Create a reusable subject for class assignments.</p></div><button type="button" class="dialog-close" data-close-dialog="subjectDialog">×</button></div><div class="form-grid">
      <label class="form-field"><span>Subject name <b>*</b></span><input id="newSubjectName" required maxlength="80" placeholder="e.g. Agricultural Science"></label>
      <label class="form-field"><span>Short code <b>*</b></span><input id="newSubjectCode" required maxlength="12" placeholder="e.g. AGR"></label>
      <label class="form-field"><span>Applicable level</span><select id="newSubjectLevel"><option>All levels</option><option>Nursery</option><option>Primary</option><option>JSS</option><option>SSS</option></select></label>
    </div><p class="form-error" id="subjectFormError" role="alert" hidden></p><div class="dialog-actions"><button type="button" class="secondary-button" data-close-dialog="subjectDialog">Cancel</button><button type="submit" class="primary-button">Add subject</button></div></form></dialog>`;
  document.getElementById("academicSession").value = academicSession;
  document.getElementById("academicSession").addEventListener("change", event => {
    academicSession = event.target.value;
    const rows = demoAssignments.filter(item => item.session === academicSession).map(item => {
      const c = demoClasses.find(x => x.id === item.classId), s = demoSubjects.find(x => x.id === item.subjectId);
      const teacher = demoStaff.find(person => person.id === item.teacherId);
      return c && s ? `<tr><td>${escapeHTML(c.name)} ${escapeHTML(c.arm)}</td><td>${escapeHTML(s.name)}</td><td>${escapeHTML(teacher?.name || "Not assigned")}</td><td>${escapeHTML(item.session)}</td></tr>` : "";
    }).join("");
    document.getElementById("academicMappingRows").innerHTML = rows || '<tr><td colspan="3">No subject assignments for this session yet.</td></tr>';
  });
  document.getElementById("addClassButton").addEventListener("click", () => document.getElementById("classDialog").showModal());
  document.getElementById("addSubjectButton").addEventListener("click", () => document.getElementById("subjectDialog").showModal());
  document.querySelectorAll("[data-close-dialog]").forEach(button => button.addEventListener("click", () => document.getElementById(button.dataset.closeDialog).close()));
  document.getElementById("classForm").addEventListener("submit", event => {
    event.preventDefault();
    const level = document.getElementById("newClassLevel").value;
    const name = document.getElementById("newClassName").value.trim();
    const arm = document.getElementById("newClassArm").value.trim();
    const error = document.getElementById("classFormError");
    if (demoClasses.some(c => c.name.toLowerCase() === name.toLowerCase() && c.arm.toLowerCase() === arm.toLowerCase())) {
      error.textContent = "That class and arm already exists."; error.hidden = false; return;
    }
    demoClasses.push({ id:`c-demo-${demoClasses.length+1}`, level, name, arm, capacity:Number(document.getElementById("newClassCapacity").value) || 30, teacher:"Not assigned" });
    document.getElementById("classDialog").close(); renderClasses(); notify("Class added to this demo session only.");
  });
  document.getElementById("subjectForm").addEventListener("submit", event => {
    event.preventDefault();
    const name = document.getElementById("newSubjectName").value.trim();
    const code = document.getElementById("newSubjectCode").value.trim().toUpperCase();
    const error = document.getElementById("subjectFormError");
    if (demoSubjects.some(s => s.name.toLowerCase() === name.toLowerCase() || s.code.toLowerCase() === code.toLowerCase())) {
      error.textContent = "A subject with that name or code already exists."; error.hidden = false; return;
    }
    demoSubjects.push({ id:`sub-demo-${demoSubjects.length+1}`, code, name, level:document.getElementById("newSubjectLevel").value });
    document.getElementById("subjectDialog").close(); renderClasses(); notify("Subject added to this demo session only.");
  });
  document.getElementById("assignmentForm").addEventListener("submit", event => {
    event.preventDefault();
    const classId = document.getElementById("assignmentClass").value;
    const subjectId = document.getElementById("assignmentSubject").value;
    const teacherId = document.getElementById("assignmentTeacher").value;
    if (demoAssignments.some(a => a.classId === classId && a.subjectId === subjectId && a.session === academicSession)) {
      notify("That subject is already assigned to this class for the selected session."); return;
    }
    demoAssignments.push({ id:`a-demo-${demoAssignments.length+1}`, classId, subjectId, teacherId, session:academicSession });
    renderClasses(); notify("Subject assigned for this demo session only.");
  });
}


const demoStaff = [
  { id:"st1", employeeNo:"GF-STAFF-001", name:"Mrs. Adebayo", email:"adebayo@example.test", role:"Teacher", employment:"Teaching", classId:"c1", subjectIds:["sub1","sub2"], status:"active" },
  { id:"st2", employeeNo:"GF-STAFF-002", name:"Mr. Bello", email:"bello@example.test", role:"Teacher", employment:"Teaching", classId:"c3", subjectIds:["sub1","sub2"], status:"active" },
  { id:"st3", employeeNo:"GF-STAFF-003", name:"Mrs. James", email:"james@example.test", role:"Teacher", employment:"Teaching", classId:"c6", subjectIds:["sub4"], status:"active" },
  { id:"st4", employeeNo:"GF-STAFF-004", name:"Mr. Yusuf", email:"yusuf@example.test", role:"Teacher", employment:"Teaching", classId:"c5", subjectIds:["sub1","sub2"], status:"active" },
  { id:"st5", employeeNo:"GF-STAFF-005", name:"Ms. Okeke", email:"okeke@example.test", role:"Accountant", employment:"Non-teaching", classId:"", subjectIds:[], status:"active" },
  { id:"st6", employeeNo:"GF-STAFF-006", name:"Mr. Danjuma", email:"danjuma@example.test", role:"Administrator", employment:"Non-teaching", classId:"", subjectIds:[], status:"inactive" }
];
let staffFilter = { query:"", employment:"all", status:"all" };

function renderStaff() {
  const query = staffFilter.query.trim().toLowerCase();
  const visible = demoStaff.filter(person => {
    const matchQuery = !query || [person.name,person.employeeNo,person.email,person.phone,person.role].join(" ").toLowerCase().includes(query);
    return matchQuery && (staffFilter.employment === "all" || person.employment === staffFilter.employment) && (staffFilter.status === "all" || person.status === staffFilter.status);
  });
  const rows = visible.map(person => {
    const cls = demoClasses.find(c => c.id === person.classId);
    const subjectNames = person.subjectIds.map(id => demoSubjects.find(s => s.id === id)?.name).filter(Boolean);
    const assignment = person.employment === "Teaching" ? (cls ? `${cls.name} ${cls.arm}` : "Not assigned") : "—";
    return `<tr><td><div class="student-identity"><span class="student-avatar">${escapeHTML(person.name.split(/\s+/).map(n=>n[0]).slice(0,2).join("").toUpperCase())}</span><span><strong>${escapeHTML(person.name)}</strong><small>${escapeHTML(person.employeeNo)}</small></span></div></td><td>${escapeHTML(person.role)}</td><td>${escapeHTML(person.employment)}</td><td>${escapeHTML(assignment)}</td><td>${escapeHTML(subjectNames.length ? subjectNames.join(", ") : "—")}</td><td>${demoAssignments.filter(a=>a.session===academicSession && (a.teacherId===person.id || (!a.teacherId && a.classId===person.classId && person.subjectIds.includes(a.subjectId)))).length} subject(s)</td><td><span class="status-pill status-${person.status === "active" ? "active" : "withdrawn"}">${person.status === "active" ? "Active" : "Inactive"}</span></td><td><button type="button" class="row-action" data-staff-edit="${escapeHTML(person.id)}">Edit</button> <button type="button" class="row-action" data-staff-status="${escapeHTML(person.id)}">${person.status === "active" ? "Deactivate" : "Activate"}</button></td></tr>`;
  }).join("");
  document.getElementById("staffRows").innerHTML = rows;
  document.getElementById("staffCount").textContent = `Showing ${visible.length} of ${demoStaff.length} demo staff`;
  document.getElementById("staffEmpty").hidden = visible.length > 0;
  document.getElementById("staffTableWrap").hidden = visible.length === 0;
  document.querySelectorAll("[data-staff-edit]").forEach(button=>button.addEventListener("click",()=>openStaffEditor(button.dataset.staffEdit)));
  document.querySelectorAll("[data-staff-status]").forEach(button=>button.addEventListener("click",()=>{
    const person=demoStaff.find(item=>item.id===button.dataset.staffStatus);
    if(!person)return;
    person.status=person.status==="active"?"inactive":"active";
    renderStaffModule();
    notify(person.status==="active"?"Staff member activated in this demo session.":"Staff member deactivated in this demo session.");
  }));
}
function renderStaffModule() {
  const teaching = demoStaff.filter(s=>s.employment==="Teaching").length;
  const active = demoStaff.filter(s=>s.status==="active").length;
  pageContent.innerHTML = `
    <div class="page-heading"><div><p class="eyebrow">GREENFIELD SCHOOL · DEMO WORKSPACE</p><h1>Staff Management</h1><p class="subheading">Maintain staff profiles, employment categories and teaching responsibilities.</p></div><button class="primary-button" id="addStaffButton">＋ <span>Add staff</span></button></div>
    <div class="notice"><span class="notice-symbol">i</span><span><strong>Demo workspace</strong> — sample staff profiles only. New entries and assignments stay in this browser session; nothing is saved to ClassBridge D1 or a live school account.</span></div>
    <div class="student-summary-grid"><article class="student-summary-card"><span>Total staff</span><strong>${demoStaff.length}</strong><small>Sample staff directory</small></article><article class="student-summary-card"><span>Teaching staff</span><strong>${teaching}</strong><small>Teachers in the preview</small></article><article class="student-summary-card"><span>Active staff</span><strong>${active}</strong><small>Across both categories</small></article></div>
    <section class="panel student-register-panel"><div class="student-register-heading"><div><h2>Staff directory</h2><p id="staffCount">Showing all demo staff</p></div><span class="updated-label"><span></span> Preview data</span></div>
      <div class="student-filters"><label class="student-search"><span>⌕</span><input id="staffSearch" type="search" placeholder="Search name, staff no., email or role" autocomplete="off"></label><label class="filter-label"><span>Employment</span><select id="staffEmployment"><option value="all">All staff</option><option>Teaching</option><option>Non-teaching</option></select></label><label class="filter-label"><span>Status</span><select id="staffStatus"><option value="all">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></select></label></div>
      <div class="table-scroll" id="staffTableWrap"><table class="student-table staff-table"><thead><tr><th>Staff member</th><th>Role</th><th>Category</th><th>Class responsibility</th><th>Subjects</th><th>Workload</th><th>Status</th><th>Action</th></tr></thead><tbody id="staffRows"></tbody></table></div><div class="student-empty" id="staffEmpty" hidden><span>⌕</span><strong>No matching staff</strong><p>Try another search or change the filters.</p></div></section>
    <footer class="page-footer"><span>© 2026 ClassBridge</span><span>Built for better school administration <b>•</b> Nigeria</span></footer>
    <dialog class="student-dialog" id="staffDialog"><form class="student-form" id="staffForm"><div class="dialog-heading"><div><p class="eyebrow">STAFF DIRECTORY</p><h2 id="staffDialogTitle">Add staff member</h2><p id="staffDialogDescription">Create a teaching or non-teaching profile.</p></div><button type="button" class="dialog-close" data-close-staff>×</button></div>
      <div class="form-grid"><label class="form-field"><span>Full name <b>*</b></span><input id="staffName" required maxlength="100" placeholder="e.g. Mrs. Grace Okafor"></label><label class="form-field"><span>Employee number <b>*</b></span><input id="staffNumber" required maxlength="30" placeholder="e.g. GF-STAFF-007"></label><label class="form-field"><span>Email address</span><input id="staffEmail" type="email" maxlength="120" placeholder="name@school.com"></label><label class="form-field"><span>Phone number</span><input id="staffPhone" type="tel" maxlength="32" placeholder="+234..."></label><label class="form-field"><span>Employment category <b>*</b></span><select id="staffCategory" required><option value="Teaching">Teaching</option><option value="Non-teaching">Non-teaching</option></select></label><label class="form-field"><span>Role / designation <b>*</b></span><select id="staffRole" required><option>Teacher</option><option>Head Teacher</option><option>Principal</option><option>Vice Principal</option><option>Accountant</option><option>Administrator</option><option>Secretary</option><option>Librarian</option><option>Laboratory Assistant</option><option>Security</option><option>Cleaner</option><option>Other</option></select></label><label class="form-field" id="staffClassField"><span>Assigned class</span><select id="staffClass"><option value="">Not assigned</option>${demoClasses.map(c=>`<option value="${c.id}">${escapeHTML(c.name)} ${escapeHTML(c.arm)}</option>`).join("")}</select></label><label class="form-field staff-subject-field" id="staffSubjectField"><span>Assigned subject</span><select id="staffSubject"><option value="">Not assigned</option>${demoSubjects.map(s=>`<option value="${s.id}">${escapeHTML(s.name)}</option>`).join("")}</select></label></div>
      <p class="form-error" id="staffFormError" role="alert" hidden></p><div class="dialog-actions"><button type="button" class="secondary-button" data-close-staff>Cancel</button><button type="submit" class="primary-button">Add staff</button></div></form></dialog>`;
  renderStaff();
  const search=document.getElementById("staffSearch");
  search.addEventListener("input",e=>{staffFilter.query=e.target.value;renderStaff();});
  document.getElementById("staffEmployment").addEventListener("change",e=>{staffFilter.employment=e.target.value;renderStaff();});
  document.getElementById("staffStatus").addEventListener("change",e=>{staffFilter.status=e.target.value;renderStaff();});
  document.getElementById("addStaffButton").addEventListener("click",()=>{const form=document.getElementById("staffForm");form.reset();form.dataset.editingId="";document.getElementById("staffDialogTitle").textContent="Add staff member";document.getElementById("staffDialogDescription").textContent="Create a teaching or non-teaching profile.";document.getElementById("staffNumber").disabled=false;document.getElementById("staffNumber").value=`GF-STAFF-${String(7+demoStaff.length-6).padStart(3,"0")}`;toggleTeaching();document.getElementById("staffDialog").showModal();});
  document.querySelectorAll("[data-close-staff]").forEach(b=>b.addEventListener("click",()=>document.getElementById("staffDialog").close()));
  const category=document.getElementById("staffCategory");
  const toggleTeaching=()=>{const enabled=category.value==="Teaching";document.getElementById("staffClassField").hidden=!enabled;document.getElementById("staffSubjectField").hidden=!enabled;};
  category.addEventListener("change",toggleTeaching);toggleTeaching();
  function openStaffEditor(id){
    const person=demoStaff.find(item=>item.id===id);if(!person)return;
    const form=document.getElementById("staffForm");form.reset();form.dataset.editingId=id;
    document.getElementById("staffDialogTitle").textContent="Edit staff profile";document.getElementById("staffDialogDescription").textContent="Update staff details and teaching responsibilities.";
    document.getElementById("staffName").value=person.name;document.getElementById("staffNumber").value=person.employeeNo;document.getElementById("staffNumber").disabled=true;
    document.getElementById("staffEmail").value=person.email||"";document.getElementById("staffPhone").value=person.phone||"";
    document.getElementById("staffCategory").value=person.employment;document.getElementById("staffRole").value=person.role;
    document.getElementById("staffClass").value=person.classId||"";document.getElementById("staffSubject").value=person.subjectIds?.[0]||"";
    toggleTeaching();document.getElementById("staffFormError").hidden=true;document.getElementById("staffDialog").showModal();
  }
  document.getElementById("staffForm").addEventListener("submit",event=>{
    event.preventDefault();
    const name=document.getElementById("staffName").value.trim(), employeeNo=document.getElementById("staffNumber").value.trim(), email=document.getElementById("staffEmail").value.trim();
    const error=document.getElementById("staffFormError");
    const editingId=event.currentTarget.dataset.editingId||"";
    if(demoStaff.some(s=>s.id!==editingId && s.employeeNo.toLowerCase()===employeeNo.toLowerCase())){error.textContent="That employee number already exists.";error.hidden=false;return;}
    if(email && demoStaff.some(s=>s.id!==editingId && s.email.toLowerCase()===email.toLowerCase())){error.textContent="That email is already in use in this preview.";error.hidden=false;return;}
    const employment=document.getElementById("staffCategory").value;
    const classId=employment==="Teaching"?document.getElementById("staffClass").value:"";
    const subjectId=employment==="Teaching"?document.getElementById("staffSubject").value:"";
    if(employment==="Teaching" && (!classId || !subjectId || !demoAssignments.some(a=>a.session===academicSession && a.classId===classId && a.subjectId===subjectId))){
      error.textContent="Choose a class and subject already assigned for the current academic session.";
      error.hidden=false;
      return;
    }
    const phone=document.getElementById("staffPhone").value.trim();
    if(editingId){const person=demoStaff.find(s=>s.id===editingId);Object.assign(person,{name,email,phone,role:document.getElementById("staffRole").value,employment,classId,subjectIds:subjectId?[subjectId]:[]});}
    else demoStaff.push({id:`st-demo-${demoStaff.length+1}`,employeeNo,name,email,phone,role:document.getElementById("staffRole").value,employment,classId,subjectIds:subjectId?[subjectId]:[],status:"active"});
    staffFilter={query:"",employment:"all",status:"all"};
    document.getElementById("staffNumber").disabled=false;document.getElementById("staffDialog").close();renderStaffModule();notify(editingId?"Staff profile updated in this demo session only.":"Staff member added to this demo session only.");
  });
}


const attendanceRecords = [];
let attendanceDraft = {};
let attendanceDate = "2026-12-05";
let attendanceClass = "Primary 4 Blue";

function attendanceLearners() {
  return students.filter(s => s.status === "active" && s.className === attendanceClass);
}
function attendanceForDay() {
  return attendanceRecords.filter(r => r.date === attendanceDate && r.className === attendanceClass);
}
function renderAttendance() {
  const classNames = [...new Set(students.filter(s=>s.status==="active").map(s=>s.className))].sort();
  if (!classNames.includes(attendanceClass)) attendanceClass = classNames[0] || "";
  const learners = attendanceLearners();
  const saved = attendanceForDay();
  const savedByStudent = new Map(saved.map(r=>[r.studentId,r.status]));
  const counts = {present:0,absent:0,late:0,excused:0,unmarked:0};
  learners.forEach(s=>{
    const status = savedByStudent.get(s.id);
    if(status) counts[status]++; else counts.unmarked++;
  });
  const responsibleClass = demoClasses.find(c => `${c.name} ${c.arm}` === attendanceClass);
  const historyByDate = new Map();
  attendanceRecords.filter(r => r.className === attendanceClass).forEach(record => {
    if (!historyByDate.has(record.date)) historyByDate.set(record.date, []);
    historyByDate.get(record.date).push(record);
  });
  const historyRows = [...historyByDate.entries()].sort((a,b)=>b[0].localeCompare(a[0])).map(([date, records]) => {
    const total = records.length;
    const count = status => records.filter(record => record.status === status).length;
    return `<tr><td><strong>${escapeHTML(new Date(date + "T00:00:00").toLocaleDateString("en-GB",{day:"2-digit",month:"short",year:"numeric"}))}</strong></td><td>${total}</td><td>${count("present")}</td><td>${count("absent")}</td><td>${count("late")}</td><td>${count("excused")}</td><td>${total ? Math.round(count("present")/total*100) : 0}%</td></tr>`;
  }).join("");
  const rows = learners.map(s=>{
    const selected = attendanceDraft[s.id] || savedByStudent.get(s.id) || "";
    return `<tr><td><div class="student-identity"><span class="student-avatar">${escapeHTML((s.first[0]+s.last[0]).toUpperCase())}</span><span><strong>${escapeHTML(s.first)} ${escapeHTML(s.last)}</strong><small>${escapeHTML(s.admission)}</small></span></div></td><td><span class="attendance-class-label">${escapeHTML(s.className)}</span></td><td><select class="attendance-status-select" data-attendance-student="${escapeHTML(s.id)}" aria-label="Attendance status for ${escapeHTML(s.first)} ${escapeHTML(s.last)}"><option value="">Not marked</option><option value="present" ${selected==="present"?"selected":""}>Present</option><option value="absent" ${selected==="absent"?"selected":""}>Absent</option><option value="late" ${selected==="late"?"selected":""}>Late</option><option value="excused" ${selected==="excused"?"selected":""}>Excused</option></select></td></tr>`;
  }).join("");
  pageContent.innerHTML = `
    <div class="page-heading"><div><p class="eyebrow">GREENFIELD SCHOOL · DEMO WORKSPACE</p><h1>Attendance Management</h1><p class="subheading">Take daily class registers and review learner attendance.</p></div><span class="updated-label"><span></span> Preview data</span></div>
    <div class="notice"><span class="notice-symbol">i</span><span><strong>Demo workspace</strong> — attendance entries are saved in memory for this browser session only. They are not written to ClassBridge D1 or a live school account.</span></div>
    <div class="attendance-controls panel"><label class="filter-label"><span>Class / arm</span><select id="attendanceClassSelect">${classNames.map(n=>`<option value="${escapeHTML(n)}" ${n===attendanceClass?"selected":""}>${escapeHTML(n)}</option>`).join("")}</select></label><label class="filter-label"><span>Attendance date</span><input id="attendanceDateInput" type="date" value="${attendanceDate}"></label><div class="attendance-control-actions"><button class="secondary-button" id="markAllPresent">Mark all present</button><button class="primary-button" id="saveAttendance">Save register</button></div></div>
    <div class="student-summary-grid attendance-summary">
      <article class="student-summary-card"><span>Class strength</span><strong>${learners.length}</strong><small>Active learners in class</small></article>
      <article class="student-summary-card"><span>Present</span><strong id="attendancePresent">${counts.present}</strong><small>Marked present</small></article>
      <article class="student-summary-card"><span>Absent / late</span><strong id="attendanceAbsentLate">${counts.absent+counts.late}</strong><small>${counts.absent} absent · ${counts.late} late</small></article>
      <article class="student-summary-card"><span>Excused / unmarked</span><strong id="attendanceExcused">${counts.excused+counts.unmarked}</strong><small>${counts.excused} excused · ${counts.unmarked} unmarked</small></article>
    </div>
    <section class="panel attendance-responsibility"><div><span class="attendance-responsibility-icon">♧</span><span><strong>Class attendance responsibility</strong><small>${escapeHTML(responsibleClass?.teacher || "No class teacher assigned")}</small></span></div><span class="attendance-responsibility-note">Assigned class teacher</span></section>
    <section class="panel student-register-panel attendance-panel"><div class="student-register-heading"><div><h2>Daily class register</h2><p id="attendanceRegisterCount">${saved.length} of ${learners.length} saved for this date</p></div><span class="updated-label"><span></span> ${escapeHTML(attendanceDate)}</span></div>
      <div class="table-scroll"><table class="student-table attendance-table"><thead><tr><th>Learner</th><th>Class / arm</th><th>Attendance status</th></tr></thead><tbody id="attendanceRows">${rows || '<tr><td colspan="3">No active learners are enrolled in this class.</td></tr>'}</tbody></table></div>
      <div class="attendance-footer"><span id="attendanceFeedback" role="status">Select a status for each learner, then save the register.</span><span>One record per learner per date</span></div>
    </section>
    <section class="panel attendance-history-panel"><div class="student-register-heading"><div><h2>Attendance history</h2><p>Saved daily summaries for this class in the current demo session</p></div><span class="updated-label"><span></span> ${historyByDate.size} day(s)</span></div><div class="table-scroll"><table class="student-table attendance-history-table"><thead><tr><th>Date</th><th>Marked</th><th>Present</th><th>Absent</th><th>Late</th><th>Excused</th><th>Present rate</th></tr></thead><tbody>${historyRows || '<tr><td colspan="7" class="attendance-history-empty">No saved attendance history for this class yet.</td></tr>'}</tbody></table></div></section>
    <footer class="page-footer"><span>© 2026 ClassBridge</span><span>Built for better school administration <b>•</b> Nigeria</span></footer>`;
  const refreshSummary = () => {
    const statuses = {};
    learners.forEach(s=>{statuses[s.id]=attendanceDraft[s.id] || savedByStudent.get(s.id) || "";});
    const vals=Object.values(statuses);
    const n=status=>vals.filter(v=>v===status).length;
    document.getElementById("attendancePresent").textContent=n("present");
    document.getElementById("attendanceAbsentLate").textContent=n("absent")+n("late");
    document.getElementById("attendanceExcused").textContent=n("excused")+n("");
    document.getElementById("attendanceRegisterCount").textContent=`${saved.length} of ${learners.length} saved for this date`;
  };
  document.querySelectorAll("[data-attendance-student]").forEach(select=>select.addEventListener("change",event=>{
    attendanceDraft[event.target.dataset.attendanceStudent]=event.target.value;
    refreshSummary();
  }));
  document.getElementById("attendanceClassSelect").addEventListener("change",event=>{
    attendanceClass=event.target.value;attendanceDraft={};renderAttendance();
  });
  document.getElementById("attendanceDateInput").addEventListener("change",event=>{
    if(!event.target.value)return;attendanceDate=event.target.value;attendanceDraft={};renderAttendance();
  });
  document.getElementById("markAllPresent").addEventListener("click",()=>{
    learners.forEach(s=>attendanceDraft[s.id]="present");
    renderAttendance();
    document.getElementById("attendanceFeedback").textContent="All learners marked present in the unsaved register.";
  });
  document.getElementById("saveAttendance").addEventListener("click",()=>{
    const missing=learners.filter(s=>!attendanceDraft[s.id] && !savedByStudent.has(s.id));
    if(missing.length){notify(`Mark all learners before saving. ${missing.length} still unmarked.`);return;}
    let added=0,updated=0;
    learners.forEach(s=>{
      const status=attendanceDraft[s.id] || savedByStudent.get(s.id);
      if(!status)return;
      const existing=attendanceRecords.findIndex(r=>r.studentId===s.id && r.date===attendanceDate);
      const record={studentId:s.id,className:s.className,date:attendanceDate,status,updatedAt:new Date().toISOString()};
      if(existing>=0){attendanceRecords[existing]=record;updated++;}else{attendanceRecords.push(record);added++;}
    });
    attendanceDraft={};
    renderAttendance();
    document.getElementById("attendanceFeedback").textContent=`Register saved in this demo session: ${added} new, ${updated} updated.`;
    notify("Attendance register saved in this demo session only.");
  });
}


const assessmentComponents=[
{id:"ac1",name:"First CA",kind:"Continuous assessment",maxScore:20,session:"2026/2027",term:"First term",classId:"c5",subjectId:"sub1"},
{id:"ac2",name:"Second CA",kind:"Continuous assessment",maxScore:20,session:"2026/2027",term:"First term",classId:"c5",subjectId:"sub1"},
{id:"ac3",name:"Examination",kind:"Examination",maxScore:60,session:"2026/2027",term:"First term",classId:"c5",subjectId:"sub1"},
{id:"ac4",name:"Class test",kind:"Test",maxScore:20,session:"2026/2027",term:"First term",classId:"c5",subjectId:"sub2"},
{id:"ac5",name:"Examination",kind:"Examination",maxScore:80,session:"2026/2027",term:"First term",classId:"c5",subjectId:"sub2"}];
let assessmentScope={session:"2026/2027",term:"First term",classId:"c5",subjectId:"sub1"};
function assessmentScopeComponents(){return assessmentComponents.filter(c=>c.session===assessmentScope.session&&c.term===assessmentScope.term&&c.classId===assessmentScope.classId&&c.subjectId===assessmentScope.subjectId);}
function renderAssessmentRows(){
 const scoped=assessmentScopeComponents(),total=scoped.reduce((n,c)=>n+c.maxScore,0);
 const cls=demoClasses.find(c=>c.id===assessmentScope.classId),sub=demoSubjects.find(s=>s.id===assessmentScope.subjectId);
 document.getElementById("assessmentRows").innerHTML=scoped.map(c=>`<tr><td><strong>${escapeHTML(c.name)}</strong><small>${escapeHTML(c.kind)}</small></td><td><strong>${c.maxScore}</strong><small>marks</small></td><td><span class="status-pill status-active">Configured</span></td><td><button type="button" class="row-action" data-remove-assessment="${escapeHTML(c.id)}">Remove</button></td></tr>`).join("")||'<tr><td colspan="4">No components configured for this scope yet.</td></tr>';
 document.getElementById("assessmentComponentCount").textContent=scoped.length;
 document.getElementById("assessmentTotalMarks").textContent=total;
 document.getElementById("assessmentRemainingMarks").textContent=Math.max(0,100-total);
 document.getElementById("assessmentScopeLabel").textContent=[assessmentScope.session,assessmentScope.term,cls?cls.name+" "+cls.arm:"",sub?.name||""].join(" · ");
 const meter=document.getElementById("assessmentProgress");meter.style.width=Math.min(100,total)+"%";meter.setAttribute("aria-valuenow",String(Math.min(100,total)));
 document.getElementById("assessmentTotalState").textContent=total===100?"Maximum total reached":"Marks available to allocate";
}
function renderAssessments(){
 const classes=demoClasses.filter(c=>demoAssignments.some(a=>a.classId===c.id&&a.session===assessmentScope.session));
 if(!classes.some(c=>c.id===assessmentScope.classId))assessmentScope.classId=classes[0]?.id||"";
 const subjects=demoSubjects.filter(s=>demoAssignments.some(a=>a.classId===assessmentScope.classId&&a.subjectId===s.id&&a.session===assessmentScope.session));
 if(!subjects.some(s=>s.id===assessmentScope.subjectId))assessmentScope.subjectId=subjects[0]?.id||"";
 pageContent.innerHTML=`
 <div class="page-heading"><div><p class="eyebrow">GREENFIELD SCHOOL · DEMO WORKSPACE</p><h1>Assessment Management</h1><p class="subheading">Configure tests, continuous assessments and examinations before score entry.</p></div><button class="primary-button" id="addAssessmentButton">＋ <span>Add component</span></button></div>
 <div class="notice"><span class="notice-symbol">i</span><span><strong>Demo workspace</strong> — illustrative assessment settings only. Changes stay in this browser session; nothing is saved to ClassBridge D1 or a live school account. Confirm the actual structure with the school.</span></div>
 <section class="panel assessment-scope-panel"><div class="assessment-scope-title"><div><h2>Assessment scope</h2><p>Each setup belongs to one session, term, class and subject.</p></div><span class="updated-label"><span></span> Preview data</span></div><div class="assessment-scope-grid">
 <label class="form-field"><span>Academic session</span><select id="assessmentSession"><option>2026/2027</option><option>2025/2026</option><option>2024/2025</option></select></label>
 <label class="form-field"><span>Term</span><select id="assessmentTerm"><option>First term</option><option>Second term</option><option>Third term</option></select></label>
 <label class="form-field"><span>Class / arm</span><select id="assessmentClass">${classes.map(c=>`<option value="${c.id}">${escapeHTML(c.name)} ${escapeHTML(c.arm)}</option>`).join("")}</select></label>
 <label class="form-field"><span>Subject</span><select id="assessmentSubject">${subjects.map(s=>`<option value="${s.id}">${escapeHTML(s.name)}</option>`).join("")}</select></label></div></section>
 <div class="student-summary-grid assessment-summary"><article class="student-summary-card"><span>Components</span><strong id="assessmentComponentCount">0</strong><small>In this scope</small></article><article class="student-summary-card"><span>Total possible marks</span><strong><span id="assessmentTotalMarks">0</span><small> / 100</small></strong><small>Configured maximum</small></article><article class="student-summary-card"><span>Marks unallocated</span><strong id="assessmentRemainingMarks">100</strong><small>Available within 100</small></article></div>
 <section class="panel assessment-panel"><div class="assessment-panel-heading"><div><h2>Assessment components</h2><p id="assessmentScopeLabel"></p></div><span class="assessment-total-note" id="assessmentTotalState">Marks available to allocate</span></div><div class="assessment-meter"><span id="assessmentProgress" role="progressbar" aria-label="Configured marks out of 100" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"></span></div><div class="table-scroll"><table class="student-table assessment-table"><thead><tr><th>Component</th><th>Maximum score</th><th>Status</th><th></th></tr></thead><tbody id="assessmentRows"></tbody></table></div><div class="assessment-guidance"><strong>Before score entry</strong><p>Confirm grade boundaries, pass marks, remarks and calculation policies with the school. This preview only configures component maximum marks.</p></div></section>
 <footer class="page-footer"><span>© 2026 ClassBridge</span><span>Built for better school administration <b>•</b> Nigeria</span></footer>
 <dialog class="student-dialog" id="assessmentDialog"><form class="student-form" id="assessmentForm"><div class="dialog-heading"><div><p class="eyebrow">ASSESSMENT SETUP</p><h2>Add assessment component</h2><p>Configure a component for the selected class and subject.</p></div><button type="button" class="dialog-close" id="closeAssessmentDialog">×</button></div>
 <div class="form-grid"><label class="form-field"><span>Component name <b>*</b></span><input id="assessmentName" required maxlength="60" placeholder="e.g. First continuous assessment"></label><label class="form-field"><span>Component type <b>*</b></span><select id="assessmentKind"><option>Continuous assessment</option><option>Test</option><option>Project</option><option>Practical</option><option>Examination</option><option>Other</option></select></label><label class="form-field"><span>Maximum score <b>*</b></span><input id="assessmentMaxScore" type="number" min="1" max="100" step="1" required placeholder="e.g. 20"></label></div>
 <p class="form-note">The combined maximum for this scope cannot exceed 100 marks. This is an illustrative preview rule; confirm the school's approved total.</p><p class="form-error" id="assessmentFormError" role="alert" hidden></p><div class="dialog-actions"><button type="button" class="secondary-button" id="cancelAssessmentDialog">Cancel</button><button type="submit" class="primary-button">Add component</button></div></form></dialog>`;
 ["assessmentSession","assessmentTerm","assessmentClass","assessmentSubject"].forEach(id=>document.getElementById(id).value=assessmentScope[id==="assessmentSession"?"session":id==="assessmentTerm"?"term":id==="assessmentClass"?"classId":"subjectId"]);
 renderAssessmentRows();
 const refresh=()=>{
  assessmentScope={session:document.getElementById("assessmentSession").value,term:document.getElementById("assessmentTerm").value,classId:document.getElementById("assessmentClass").value,subjectId:""};
  const choices=demoSubjects.filter(s=>demoAssignments.some(a=>a.classId===assessmentScope.classId&&a.subjectId===s.id&&a.session===assessmentScope.session));
  const select=document.getElementById("assessmentSubject");select.innerHTML=choices.map(s=>`<option value="${s.id}">${escapeHTML(s.name)}</option>`).join("");assessmentScope.subjectId=choices[0]?.id||"";renderAssessmentRows();
 };
 ["assessmentSession","assessmentTerm","assessmentClass"].forEach(id=>document.getElementById(id).addEventListener("change",refresh));
 document.getElementById("assessmentSubject").addEventListener("change",e=>{assessmentScope.subjectId=e.target.value;renderAssessmentRows();});
 const dialog=document.getElementById("assessmentDialog");
 document.getElementById("addAssessmentButton").addEventListener("click",()=>{document.getElementById("assessmentForm").reset();document.getElementById("assessmentFormError").hidden=true;dialog.showModal();});
 document.getElementById("closeAssessmentDialog").addEventListener("click",()=>dialog.close());document.getElementById("cancelAssessmentDialog").addEventListener("click",()=>dialog.close());
 document.getElementById("assessmentRows").addEventListener("click",e=>{const b=e.target.closest("[data-remove-assessment]");if(!b)return;const i=assessmentComponents.findIndex(c=>c.id===b.dataset.removeAssessment);if(i>=0){assessmentComponents.splice(i,1);renderAssessmentRows();notify("Component removed from this demo session.");}});
 document.getElementById("assessmentForm").addEventListener("submit",e=>{
  e.preventDefault();const name=document.getElementById("assessmentName").value.trim(),kind=document.getElementById("assessmentKind").value,maxScore=Number(document.getElementById("assessmentMaxScore").value),error=document.getElementById("assessmentFormError"),scoped=assessmentScopeComponents();
  if(!name||!Number.isInteger(maxScore)||maxScore<1||maxScore>100){error.textContent="Enter a name and a whole-number maximum score from 1 to 100.";error.hidden=false;return;}
  if(scoped.some(c=>c.name.toLowerCase()===name.toLowerCase())){error.textContent="A component with that name already exists in this class, subject, session and term.";error.hidden=false;return;}
  const total=scoped.reduce((sum,c)=>sum+c.maxScore,0);if(total+maxScore>100){error.textContent=`This component would take the total to ${total+maxScore}. The maximum is 100 marks.`;error.hidden=false;return;}
  assessmentComponents.push({id:`ac-demo-${assessmentComponents.length+1}`,name,kind,maxScore,...assessmentScope});dialog.close();renderAssessmentRows();notify("Assessment component added to this demo session only.");
 });
}


const resultDrafts=[];
let resultScope={session:"2026/2027",term:"First term",classId:"c5",subjectId:"sub1"};
let resultWorking={};
function resultScopeComponents(){return assessmentComponents.filter(c=>c.session===resultScope.session&&c.term===resultScope.term&&c.classId===resultScope.classId&&c.subjectId===resultScope.subjectId);}
function resultScopeStudents(){const cls=demoClasses.find(c=>c.id===resultScope.classId);if(!cls)return [];const className=cls.name+" "+cls.arm;return students.filter(s=>s.className===className&&s.status==="active");}
function resultScopeKey(){return [resultScope.session,resultScope.term,resultScope.classId,resultScope.subjectId].join("|");}
function resultCellKey(studentId,componentId){return studentId+"|"+componentId;}
function resultScoreValue(studentId,componentId){return resultWorking[resultCellKey(studentId,componentId)]||{status:"missing",score:""};}
function updateResultSummary(){
 const components=resultScopeComponents(),learners=resultScopeStudents();let missing=0,scored=0,absent=0,exempt=0,invalid=0;
 for(const learner of learners)for(const component of components){const cell=resultScoreValue(learner.id,component.id);if(cell.status==="missing")missing++;else if(cell.status==="scored"){scored++;if(cell.score===""||!Number.isFinite(Number(cell.score))||Number(cell.score)<0||Number(cell.score)>component.maxScore)invalid++;}else if(cell.status==="absent")absent++;else if(cell.status==="exempt")exempt++;}
 document.getElementById("resultLearnerCount").textContent=learners.length;document.getElementById("resultMissingCount").textContent=missing;document.getElementById("resultScoredCount").textContent=scored;document.getElementById("resultAbsentCount").textContent=absent;document.getElementById("resultExemptCount").textContent=exempt;
 const draft=resultDrafts.find(d=>d.key===resultScopeKey());document.getElementById("resultDraftStatus").textContent=draft?(draft.missing?"Draft saved · incomplete":"Draft saved · all entries marked"):"Not saved";document.getElementById("resultDraftStatus").className=draft?"result-draft-saved":"result-draft-pending";
 document.getElementById("saveResultDraft").disabled=!components.length||!learners.length||invalid>0;
}
function renderResultGrid(){
 const components=resultScopeComponents(),learners=resultScopeStudents(),head=document.getElementById("resultGridHead"),body=document.getElementById("resultGridBody");
 head.innerHTML='<tr><th class="result-student-head">Learner</th>'+components.map(c=>'<th><span>'+escapeHTML(c.name)+'</span><small>Max: '+c.maxScore+'</small></th>').join("")+'<th>Entry status</th></tr>';
 body.innerHTML=learners.map(learner=>{
  const cells=components.map(component=>{const cell=resultScoreValue(learner.id,component.id);return '<td class="result-score-cell"><select aria-label="'+escapeHTML(studentName(learner))+' — '+escapeHTML(component.name)+' status" data-result-status data-student="'+escapeHTML(learner.id)+'" data-component="'+escapeHTML(component.id)+'"><option value="missing" '+(cell.status==="missing"?"selected":"")+' >Missing</option><option value="scored" '+(cell.status==="scored"?"selected":"")+' >Scored</option><option value="absent" '+(cell.status==="absent"?"selected":"")+' >Absent</option><option value="exempt" '+(cell.status==="exempt"?"selected":"")+' >Exempt</option></select><input aria-label="'+escapeHTML(studentName(learner))+' — '+escapeHTML(component.name)+' score out of '+component.maxScore+'" data-result-score data-student="'+escapeHTML(learner.id)+'" data-component="'+escapeHTML(component.id)+'" type="number" min="0" max="'+component.maxScore+'" step="0.5" value="'+(cell.score===undefined?"":escapeHTML(cell.score))+'" '+(cell.status!=="scored"?"disabled":"")+' placeholder="/ '+component.maxScore+'"></td>';}).join("");
  const statuses=components.map(c=>resultScoreValue(learner.id,c.id).status),missing=statuses.filter(s=>s==="missing").length,state=missing?"Incomplete":statuses.length?"Marked":"No components";
  return '<tr><td class="result-learner-cell"><strong>'+escapeHTML(studentName(learner))+'</strong><small>'+escapeHTML(learner.admission)+'</small></td>'+cells+'<td><span class="result-entry-state '+(missing?"incomplete":"marked")+'">'+state+'</span></td></tr>';
 }).join("")||'<tr><td colspan="'+Math.max(2,components.length+2)+'" class="result-empty-cell">No active learners are registered in this class, or no assessment components are configured for this subject. Check the student register and Assessment Management first.</td></tr>';
 document.getElementById("resultGridWrap").hidden=!components.length||!learners.length;document.getElementById("resultNoGrid").hidden=!!components.length&&!!learners.length;updateResultSummary();
}
function renderResults(){
 const classes=demoClasses.filter(c=>demoAssignments.some(a=>a.classId===c.id&&a.session===resultScope.session));if(!classes.some(c=>c.id===resultScope.classId))resultScope.classId=classes[0]?.id||"";
 const subjects=demoSubjects.filter(s=>demoAssignments.some(a=>a.classId===resultScope.classId&&a.subjectId===s.id&&a.session===resultScope.session));if(!subjects.some(s=>s.id===resultScope.subjectId))resultScope.subjectId=subjects[0]?.id||"";
 const saved=resultDrafts.find(d=>d.key===resultScopeKey());resultWorking=saved?JSON.parse(JSON.stringify(saved.entries)):{};
 pageContent.innerHTML=`
 <div class="page-heading"><div><p class="eyebrow">GREENFIELD SCHOOL · DEMO WORKSPACE</p><h1>Results &amp; Score Entry</h1><p class="subheading">Enter component scores, record non-score outcomes and save a working draft.</p></div><span class="updated-label"><span></span> Draft workspace</span></div>
 <div class="notice"><span class="notice-symbol">i</span><span><strong>Demo workspace</strong> — score entries are synthetic and remain in this browser session only. This screen does not write to D1, submit results, approve scores or publish report cards. Use only school-approved assessment settings and marking policies.</span></div>
 <section class="panel result-scope-panel"><div class="assessment-scope-title"><div><h2>Result sheet scope</h2><p>Select the academic context for this score sheet.</p></div><span class="result-draft-pending" id="resultDraftStatus">Not saved</span></div><div class="assessment-scope-grid">
 <label class="form-field"><span>Academic session</span><select id="resultSession"><option>2026/2027</option><option>2025/2026</option><option>2024/2025</option></select></label><label class="form-field"><span>Term</span><select id="resultTerm"><option>First term</option><option>Second term</option><option>Third term</option></select></label><label class="form-field"><span>Class / arm</span><select id="resultClass">${classes.map(c=>'<option value="'+c.id+'">'+escapeHTML(c.name)+' '+escapeHTML(c.arm)+'</option>').join("")}</select></label><label class="form-field"><span>Subject</span><select id="resultSubject">${subjects.map(s=>'<option value="'+s.id+'">'+escapeHTML(s.name)+'</option>').join("")}</select></label></div></section>
 <div class="student-summary-grid result-summary"><article class="student-summary-card"><span>Learners</span><strong id="resultLearnerCount">0</strong><small>Active in selected class</small></article><article class="student-summary-card"><span>Scored entries</span><strong id="resultScoredCount">0</strong><small>Scores entered</small></article><article class="student-summary-card"><span>Missing entries</span><strong id="resultMissingCount">0</strong><small>Still to be marked</small></article><article class="student-summary-card"><span>Absent / exempt</span><strong><span id="resultAbsentCount">0</span> / <span id="resultExemptCount">0</span></strong><small>Recorded separately</small></article></div>
 <section class="panel result-grid-panel"><div class="assessment-panel-heading"><div><h2>Score sheet</h2><p>Choose an entry status for each learner and component. Enter a score only when status is Scored.</p></div><button class="primary-button" id="saveResultDraft">Save draft</button></div>
 <div class="result-rules"><span><b>Scored</b> requires a numeric mark within the component maximum.</span><span><b>Absent</b> and <b>Exempt</b> are separate from a zero score.</span><span><b>Missing</b> remains incomplete and is never silently converted to zero.</span></div>
 <div class="table-scroll result-grid-wrap" id="resultGridWrap"><table class="student-table result-table"><thead id="resultGridHead"></thead><tbody id="resultGridBody"></tbody></table></div><div class="result-empty" id="resultNoGrid" hidden>Configure at least one assessment component and register active learners in the selected class before entering scores.</div>
 <div class="result-validation" id="resultValidation" role="status" aria-live="polite">Drafts may be saved while entries are incomplete. Invalid scores must be corrected first.</div></section><footer class="page-footer"><span>© 2026 ClassBridge</span><span>Built for better school administration <b>•</b> Nigeria</span></footer>`;
 ["resultSession","resultTerm","resultClass","resultSubject"].forEach(id=>document.getElementById(id).value=resultScope[id==="resultSession"?"session":id==="resultTerm"?"term":id==="resultClass"?"classId":"subjectId"]);
 renderResultGrid();
 const refreshScope=()=>{resultScope={session:document.getElementById("resultSession").value,term:document.getElementById("resultTerm").value,classId:document.getElementById("resultClass").value,subjectId:""};const options=demoSubjects.filter(s=>demoAssignments.some(a=>a.classId===resultScope.classId&&a.subjectId===s.id&&a.session===resultScope.session));const select=document.getElementById("resultSubject");select.innerHTML=options.map(s=>'<option value="'+s.id+'">'+escapeHTML(s.name)+'</option>').join("");resultScope.subjectId=options[0]?.id||"";renderResults();};
 ["resultSession","resultTerm","resultClass"].forEach(id=>document.getElementById(id).addEventListener("change",refreshScope));
 document.getElementById("resultSubject").addEventListener("change",e=>{resultScope.subjectId=e.target.value;renderResults();});
 document.getElementById("resultGridBody").addEventListener("change",e=>{const target=e.target;if(!target.matches("[data-result-status],[data-result-score]"))return;const key=resultCellKey(target.dataset.student,target.dataset.component),cell={...resultScoreValue(target.dataset.student,target.dataset.component)};if(target.matches("[data-result-status]")){cell.status=target.value;if(cell.status!=="scored")cell.score="";}else cell.score=target.value;resultWorking[key]=cell;if(target.matches("[data-result-status]"))renderResultGrid();else updateResultSummary();});
 document.getElementById("saveResultDraft").addEventListener("click",()=>{
  const components=resultScopeComponents(),learners=resultScopeStudents();let invalid=[];
  for(const learner of learners)for(const component of components){const cell=resultScoreValue(learner.id,component.id);if(cell.status==="scored"&&(cell.score===""||!Number.isFinite(Number(cell.score))||Number(cell.score)<0||Number(cell.score)>component.maxScore))invalid.push(studentName(learner)+" · "+component.name);}
  const validation=document.getElementById("resultValidation");if(invalid.length){validation.textContent="Cannot save: correct scores that are blank, negative or above their component maximum. "+invalid.slice(0,3).join("; ");validation.classList.add("error");return;}
  const missing=learners.reduce((n,learner)=>n+components.filter(c=>resultScoreValue(learner.id,c.id).status==="missing").length,0),draft={key:resultScopeKey(),scope:{...resultScope},entries:JSON.parse(JSON.stringify(resultWorking)),missing,savedAt:new Date().toISOString()};
  const index=resultDrafts.findIndex(d=>d.key===draft.key);if(index>=0)resultDrafts[index]=draft;else resultDrafts.push(draft);
  validation.textContent=missing?"Draft saved in this demo session, but "+missing+" entries are still missing. It is not ready for submission.":"Draft saved in this demo session. All component entries have a status; review is still required.";validation.classList.remove("error");updateResultSummary();notify("Result draft saved in this demo session only.");
 });
}

const demoGradeBands=STANDARD_GRADE_BANDS.map(b=>({...b}));
let reportPolicy={bands:demoGradeBands.map(b=>({...b})),absencePolicy:"incomplete",exemptionPolicy:"incomplete"};
let reportScope={session:"2026/2027",term:"First term",classId:"c5"};
function reportLearners(){const c=demoClasses.find(x=>x.id===reportScope.classId);return c?students.filter(s=>s.className===c.name+" "+c.arm&&s.status==="active"):[];}
function reportSubjects(){return demoSubjects.filter(s=>demoAssignments.some(a=>a.classId===reportScope.classId&&a.subjectId===s.id&&a.session===reportScope.session));}
function reportSubjectResult(learner,subject){const key=[reportScope.session,reportScope.term,reportScope.classId,subject.id].join("|"),draft=resultDrafts.find(d=>d.key===key);if(!draft)return{status:"incomplete",reason:"No saved score draft."};const components=assessmentComponents.filter(c=>c.session===reportScope.session&&c.term===reportScope.term&&c.classId===reportScope.classId&&c.subjectId===subject.id);return calculateSubjectResult({components,entries:draft.entries,studentId:learner.id,gradeBands:reportPolicy.bands,absencePolicy:reportPolicy.absencePolicy,exemptionPolicy:reportPolicy.exemptionPolicy});}
function renderReportRows(){const learners=reportLearners(),subjects=reportSubjects(),termById=new Map(learners.map(l=>[l.id,calculateTermResult(subjects.map(s=>reportSubjectResult(l,s)))])),ranks=rankTermResults([...termById].map(([id,result])=>({id,result})));document.getElementById("reportRows").innerHTML=learners.map(learner=>{const results=subjects.map(s=>reportSubjectResult(learner,s)),term=termById.get(learner.id),cells=results.map(r=>r.status==="complete"?'<td><strong>'+r.earned+'/'+r.possible+'</strong><small>'+r.percentage.toFixed(1)+'% · '+escapeHTML(r.grade)+' · '+escapeHTML(r.remark)+'</small></td>':'<td><span class="report-incomplete">Incomplete</span><small>'+escapeHTML(r.reason||"Not calculated")+'</small></td>').join("");return'<tr><td class="result-learner-cell"><strong>'+escapeHTML(studentName(learner))+'</strong><small>'+escapeHTML(learner.admission)+'</small></td>'+cells+'<td>'+(term.status==="complete"?'<strong>'+term.earned+'/'+term.possible+'</strong><small>'+term.percentage.toFixed(1)+'% · '+ordinal(ranks.get(learner.id).position)+' of '+ranks.get(learner.id).outOf+'</small>':'<span class="report-incomplete">Pending</span><small>Complete all included subjects</small>')+'</td></tr>';}).join("")||'<tr><td colspan="'+(subjects.length+2)+'" class="result-empty-cell">No active learners are in this class.</td></tr>';document.getElementById("reportLearnerCount").textContent=learners.length;document.getElementById("reportSubjectCount").textContent=subjects.length;document.getElementById("reportCompleteCount").textContent=learners.filter(l=>calculateTermResult(subjects.map(s=>reportSubjectResult(l,s))).status==="complete").length;}
function renderReports(){const classes=demoClasses.filter(c=>demoAssignments.some(a=>a.classId===c.id&&a.session===reportScope.session));if(!classes.some(c=>c.id===reportScope.classId))reportScope.classId=classes[0]?.id||"";const bandText=reportPolicy.bands.map(b=>b.grade+"|"+b.min+"|"+b.remark).join("\n");pageContent.innerHTML=`
<div class="page-heading"><div><p class="eyebrow">GREENFIELD SCHOOL · DEMO WORKSPACE</p><h1>Report Cards</h1><p class="subheading">Calculate subject totals, percentages, grades and term summaries.</p></div><button class="primary-button" id="printReports">Print preview</button></div>
<div class="notice"><span class="notice-symbol">i</span><span><strong>Illustrative report preview</strong> — grading bands are examples, not school-approved policy. Calculations use saved in-memory score drafts only; nothing is persisted or officially published.</span></div>
<section class="panel attendance-report-panel"><div class="assessment-panel-heading"><div><h2>Attendance reports</h2><p>Compare class attendance over a selected date range.</p></div><div class="attendance-report-actions"><span class="updated-label"><span></span> Session data</span><button class="secondary-button" id="exportAttendanceReport">Export CSV</button></div></div><div class="attendance-report-filters"><label class="form-field"><span>From</span><input id="attendanceReportFrom" type="date" value="2026-12-01"></label><label class="form-field"><span>To</span><input id="attendanceReportTo" type="date" value="2026-12-31"></label><label class="form-field"><span>Class / arm</span><select id="attendanceReportClass"><option value="all">All classes</option>${demoClasses.map(c=>'<option value="'+c.id+'">'+escapeHTML(c.name)+' '+escapeHTML(c.arm)+'</option>').join("")}</select></label></div><div class="student-summary-grid attendance-report-summary"><article class="student-summary-card"><span>Marked records</span><strong id="attendanceReportMarked">0</strong><small>Saved attendance entries</small></article><article class="student-summary-card"><span>Present</span><strong id="attendanceReportPresent">0</strong><small>Present records</small></article><article class="student-summary-card"><span>Attendance rate</span><strong id="attendanceReportRate">—</strong><small>Present plus late ÷ marked</small></article><article class="student-summary-card"><span>Classes included</span><strong id="attendanceReportClasses">0</strong><small>With saved records</small></article></div><div class="table-scroll"><table class="student-table attendance-report-table"><thead><tr><th>Class / arm</th><th>Marked</th><th>Present</th><th>Absent</th><th>Late</th><th>Excused</th><th>Attendance rate</th></tr></thead><tbody id="attendanceReportRows"><tr><td colspan="7">No saved attendance records in this date range.</td></tr></tbody></table></div><div class="assessment-panel-heading attendance-daily-heading"><div><h3>Daily attendance trend</h3><p>Daily totals across the selected classes.</p></div></div><div class="table-scroll"><table class="student-table attendance-report-table"><thead><tr><th>Date</th><th>Marked</th><th>Present</th><th>Absent</th><th>Late</th><th>Excused</th><th>Attendance rate</th></tr></thead><tbody id="attendanceReportDailyRows"><tr><td colspan="7">No daily records available.</td></tr></tbody></table></div><p class="form-note">Attendance reports use saved demo-session entries only. Late learners are included in the attendance rate; unmarked learners are not included in the denominator.</p></section>
<section class="panel report-policy-panel"><div class="assessment-scope-title"><div><h2>Calculation policy</h2><p>Grade | minimum percentage | remark (one per line)</p></div><span class="updated-label"><span></span> Demo policy</span></div><label class="form-field report-bands-field"><span>Editable grade bands</span><textarea id="reportGradeBands" rows="5" spellcheck="false">${escapeHTML(bandText)}</textarea></label><div class="report-policy-options"><label class="form-field"><span>Absent treatment</span><select id="reportAbsencePolicy"><option value="incomplete">Keep incomplete</option><option value="exclude">Exclude from denominator</option></select></label><label class="form-field"><span>Exempt treatment</span><select id="reportExemptionPolicy"><option value="incomplete">Keep incomplete</option><option value="exclude">Exclude from denominator</option></select></label><button class="secondary-button" id="applyReportPolicy">Apply policy</button></div><p class="form-note">Missing scores always block calculation. Absent/exempt exclusion requires an explicit policy selection. Positions are ranked only among learners with complete results (ties share a place); promotion decisions are never made automatically.</p><p id="reportPolicyError" class="form-error" role="alert" hidden></p></section>
<section class="panel result-scope-panel"><div class="assessment-scope-title"><div><h2>Report scope</h2><p>Choose session, term and class.</p></div></div><div class="assessment-scope-grid"><label class="form-field"><span>Academic session</span><select id="reportSession"><option>2026/2027</option><option>2025/2026</option><option>2024/2025</option></select></label><label class="form-field"><span>Term</span><select id="reportTerm"><option>First term</option><option>Second term</option><option>Third term</option></select></label><label class="form-field"><span>Class / arm</span><select id="reportClass">${classes.map(c=>'<option value="'+c.id+'">'+escapeHTML(c.name)+' '+escapeHTML(c.arm)+'</option>').join("")}</select></label></div></section>
<div class="student-summary-grid result-summary"><article class="student-summary-card"><span>Active learners</span><strong id="reportLearnerCount">0</strong><small>Selected class</small></article><article class="student-summary-card"><span>Subjects</span><strong id="reportSubjectCount">0</strong><small>Assigned in session</small></article><article class="student-summary-card"><span>Complete term summaries</span><strong id="reportCompleteCount">0</strong><small>All included subjects complete</small></article></div>
<section class="panel result-grid-panel report-preview-panel"><div class="assessment-panel-heading"><div><h2>Term report preview</h2><p>Incomplete outcomes are not converted to zero.</p></div><span class="updated-label"><span></span> Not published</span></div><div class="table-scroll"><table class="student-table report-table"><thead><tr><th>Learner</th>${reportSubjects().map(s=>'<th>'+escapeHTML(s.name)+'</th>').join("")}<th>Term summary</th></tr></thead><tbody id="reportRows"></tbody></table></div><div class="result-validation">No positions, rankings or promotion decisions. School-approved report-card layout and official publication remain outstanding.</div></section><footer class="page-footer"><span>© 2026 ClassBridge</span><span>Built for better school administration <b>•</b> Nigeria</span></footer>`;
function renderAttendanceReport(){const from=document.getElementById("attendanceReportFrom"),to=document.getElementById("attendanceReportTo"),classSelect=document.getElementById("attendanceReportClass");const update=()=>{const start=from.value,end=to.value,selected=classSelect.value;const invalid=!!(start&&end&&start>end);[from,to].forEach(input=>input.setCustomValidity(invalid?"Start date must be on or before end date.":""));if(invalid)return;const records=attendanceRecords.filter(r=>(!start||r.date>=start)&&(!end||r.date<=end)&&(selected==="all"||demoClasses.some(c=>c.id===selected&&r.className===c.name+" "+c.arm)));const grouped=new Map();records.forEach(r=>{if(!grouped.has(r.className))grouped.set(r.className,{present:0,absent:0,late:0,excused:0});if(Object.hasOwn(grouped.get(r.className),r.status))grouped.get(r.className)[r.status]++;});const totals=[...grouped.values()].reduce((t,v)=>{Object.keys(t).forEach(k=>t[k]+=v[k]);return t;},{present:0,absent:0,late:0,excused:0});const marked=Object.values(totals).reduce((n,v)=>n+v,0),rate=marked?Math.round((totals.present+totals.late)/marked*100):null;document.getElementById("attendanceReportMarked").textContent=marked;document.getElementById("attendanceReportPresent").textContent=totals.present;document.getElementById("attendanceReportRate").textContent=rate===null?"—":rate+"%";document.getElementById("attendanceReportClasses").textContent=grouped.size;document.getElementById("attendanceReportRows").innerHTML=[...grouped.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([name,v])=>{const n=v.present+v.absent+v.late+v.excused,p=n?Math.round((v.present+v.late)/n*100):0;return'<tr><td><strong>'+escapeHTML(name)+'</strong></td><td>'+n+'</td><td>'+v.present+'</td><td>'+v.absent+'</td><td>'+v.late+'</td><td>'+v.excused+'</td><td>'+p+'%</td></tr>';}).join("")||'<tr><td colspan="7">No saved attendance records in this date range.</td></tr>';const daily=new Map();records.forEach(r=>{if(!daily.has(r.date))daily.set(r.date,{present:0,absent:0,late:0,excused:0});if(Object.hasOwn(daily.get(r.date),r.status))daily.get(r.date)[r.status]++;});document.getElementById("attendanceReportDailyRows").innerHTML=[...daily.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([date,v])=>{const n=v.present+v.absent+v.late+v.excused,p=n?Math.round((v.present+v.late)/n*100):0;return'<tr><td>'+escapeHTML(date)+'</td><td>'+n+'</td><td>'+v.present+'</td><td>'+v.absent+'</td><td>'+v.late+'</td><td>'+v.excused+'</td><td>'+p+'%</td></tr>';}).join("")||'<tr><td colspan="7">No daily records available.</td></tr>';};[from,to,classSelect].forEach(el=>el.addEventListener("change",update));document.getElementById("exportAttendanceReport").addEventListener("click",()=>{const start=from.value,end=to.value,selected=classSelect.value,rows=attendanceRecords.filter(r=>(!start||r.date>=start)&&(!end||r.date<=end)&&(selected==="all"||demoClasses.some(c=>c.id===selected&&r.className===c.name+" "+c.arm)));const quote=value=>'"'+String(value??"").replace(/"/g,'""')+'"';const csv=["Date,Class,Present,Absent,Late,Excused",...rows.map(r=>[r.date,r.className,r.status==="present"?1:0,r.status==="absent"?1:0,r.status==="late"?1:0,r.status==="excused"?1:0].map(quote).join(","))].join("\\n");const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"})),link=document.createElement("a");link.href=url;link.download="classbridge-attendance-report.csv";link.click();URL.revokeObjectURL(url);});update();}
renderAttendanceReport();["reportSession","reportTerm","reportClass"].forEach(id=>document.getElementById(id).value=reportScope[id==="reportSession"?"session":id==="reportTerm"?"term":"classId"]);document.getElementById("reportAbsencePolicy").value=reportPolicy.absencePolicy;document.getElementById("reportExemptionPolicy").value=reportPolicy.exemptionPolicy;renderReportRows();
const refresh=()=>{reportScope={session:document.getElementById("reportSession").value,term:document.getElementById("reportTerm").value,classId:document.getElementById("reportClass").value};renderReports();};["reportSession","reportTerm","reportClass"].forEach(id=>document.getElementById(id).addEventListener("change",refresh));
document.getElementById("applyReportPolicy").addEventListener("click",()=>{const bands=document.getElementById("reportGradeBands").value.split("\n").map(x=>x.trim()).filter(Boolean).map(line=>{const p=line.split("|");return{grade:p[0],min:Number(p[1]),remark:p.slice(2).join("|").trim()};}),checked=validateGradeBands(bands),error=document.getElementById("reportPolicyError");if(!checked.valid){error.textContent=checked.error;error.hidden=false;return;}reportPolicy={bands:checked.bands,absencePolicy:document.getElementById("reportAbsencePolicy").value,exemptionPolicy:document.getElementById("reportExemptionPolicy").value};error.hidden=true;renderReportRows();notify("Illustrative calculation policy applied in this session.");});document.getElementById("printReports").addEventListener("click",()=>window.print());}

let schoolSettingsDraft = {
  name: "Greenfield School", shortName: "GS", email: "", phone: "", address: "",
  levels: ["Nursery", "Primary", "JSS", "SSS"],
  session: "2026/2027", terms: ["First term", "Second term", "Third term"]
};

function renderSchoolSettings() {
  pageContent.innerHTML = `
    <div class="page-heading">
      <div><p class="eyebrow">GREENFIELD SCHOOL · DEMO WORKSPACE</p><h1>School settings</h1><p class="subheading">Set up your school's identity and academic calendar.</p></div>
      <button class="primary-button" id="saveSchoolSettings">Save changes</button>
    </div>
    <div class="notice"><span class="notice-symbol">i</span><span><strong>Preview only</strong> — changes are held in this browser session. They are not saved to D1 or a live school account.</span></div>
    <form id="schoolSettingsForm" class="settings-layout">
      <section class="panel settings-panel">
        <div class="panel-heading"><div><h2>School profile</h2><p>Basic details displayed across the school workspace.</p></div></div>
        <div class="settings-form-grid">
          <label class="form-field"><span>School name <b>*</b></span><input name="name" required maxlength="120" value="${escapeHTML(schoolSettingsDraft.name)}"></label>
          <label class="form-field"><span>Short name / initials</span><input name="shortName" maxlength="12" value="${escapeHTML(schoolSettingsDraft.shortName)}"></label>
          <label class="form-field"><span>Official email</span><input name="email" type="email" maxlength="160" value="${escapeHTML(schoolSettingsDraft.email)}" placeholder="school@example.com"></label>
          <label class="form-field"><span>Phone number</span><input name="phone" type="tel" maxlength="32" value="${escapeHTML(schoolSettingsDraft.phone)}" placeholder="+234..."></label>
          <label class="form-field settings-wide"><span>School address</span><textarea name="address" rows="3" maxlength="500" placeholder="Enter the school's address">${escapeHTML(schoolSettingsDraft.address)}</textarea></label>
        </div>
      </section>
      <section class="panel settings-panel">
        <div class="panel-heading"><div><h2>School levels</h2><p>Select the levels offered by this school.</p></div></div>
        <div class="settings-levels">${["Nursery","Primary","JSS","SSS"].map(level => `<label class="settings-check"><input type="checkbox" name="levels" value="${level}" ${schoolSettingsDraft.levels.includes(level) ? "checked" : ""}><span>${level === "JSS" ? "Junior secondary (JSS)" : level === "SSS" ? "Senior secondary (SSS)" : level}</span></label>`).join("")}</div>
      </section>
      <section class="panel settings-panel">
        <div class="panel-heading"><div><h2>Academic calendar</h2><p>Choose the current session and the terms used by your school.</p></div></div>
        <div class="settings-form-grid">
          <label class="form-field"><span>Current academic session</span><select name="session">${["2026/2027","2027/2028","2025/2026","2024/2025"].map(value => `<option ${schoolSettingsDraft.session === value ? "selected" : ""}>${value}</option>`).join("")}</select></label>
        </div>
        <div class="settings-levels">${["First term","Second term","Third term"].map(term => `<label class="settings-check"><input type="checkbox" name="terms" value="${term}" ${schoolSettingsDraft.terms.includes(term) ? "checked" : ""}><span>${term}</span></label>`).join("")}</div>
      </section>
    </form>
    <footer class="page-footer"><span>© 2026 ClassBridge</span><span>Built for better school administration <b>•</b> Nigeria</span></footer>`;
  const form = document.getElementById("schoolSettingsForm");
  document.getElementById("saveSchoolSettings").addEventListener("click", () => {
    if (!form.reportValidity()) return;
    const data = new FormData(form);
    const levels = data.getAll("levels"), terms = data.getAll("terms");
    if (!levels.length || !terms.length) {
      notify("Select at least one school level and one academic term.");
      return;
    }
    schoolSettingsDraft = {
      name: String(data.get("name")).trim(), shortName: String(data.get("shortName")).trim(),
      email: String(data.get("email")).trim(), phone: String(data.get("phone")).trim(),
      address: String(data.get("address")).trim(), levels, terms, session: String(data.get("session"))
    };
    document.querySelector(".school-name strong").textContent = schoolSettingsDraft.name;
    document.querySelector(".school-avatar").textContent = schoolSettingsDraft.shortName || "SC";
    notify("School settings updated in this demo session only.");
  });
}


let setupDraft={name:"Greenfield School",session:"2026/2027",level:"Primary",terms:"Three terms",classes:"Nursery 1, Nursery 2, Primary 1, Primary 2"};
let setupStep=1;
function renderSchoolSetupWizard(){
 const labels=["School profile","Academic structure","Classes","Review"];
 let body="";
 if(setupStep===1) body='<label class="form-field"><span>School name *</span><input id="setupName" required maxlength="120" value="'+escapeHTML(setupDraft.name)+'"></label>';
 if(setupStep===2) body='<div class="settings-form-grid"><label class="form-field"><span>Academic session</span><select id="setupSession"><option>2026/2027</option><option>2027/2028</option><option>2025/2026</option></select></label><label class="form-field"><span>School levels</span><select id="setupLevel"><option>Nursery</option><option>Primary</option><option>JSS</option><option>SSS</option><option>Nursery, Primary</option><option>Primary, JSS, SSS</option></select></label><label class="form-field"><span>Academic terms</span><select id="setupTerms"><option>Three terms</option><option>Two semesters</option></select></label></div>';
 if(setupStep===3) body='<label class="form-field"><span>Class names (separate with commas)</span><textarea id="setupClasses" rows="4">'+escapeHTML(setupDraft.classes)+'</textarea></label>';
 if(setupStep===4) body='<div class="setup-review-grid"><div><small>School</small><strong>'+escapeHTML(setupDraft.name)+'</strong></div><div><small>Session</small><strong>'+escapeHTML(setupDraft.session)+'</strong></div><div><small>Levels</small><strong>'+escapeHTML(setupDraft.level)+'</strong></div><div><small>Terms</small><strong>'+escapeHTML(setupDraft.terms)+'</strong></div><div><small>Classes</small><strong>'+escapeHTML(setupDraft.classes)+'</strong></div></div><div class="notice setup-demo-note"><span class="notice-symbol">i</span><span>Demo only. Finishing does not create live school records or write to D1.</span></div>';
 pageContent.innerHTML='<div class="page-heading"><div><p class="eyebrow">CLASSBRIDGE · FIRST-TIME SETUP</p><h1>Set up your school</h1><p class="subheading">Prepare your school workspace in four short steps.</p></div></div><div class="setup-stepper">'+labels.map((x,i)=>'<div class="setup-step '+(i+1===setupStep?'current':i+1<setupStep?'complete':'')+'"><span>'+(i+1<setupStep?'✓':i+1)+'</span><small>'+x+'</small></div>').join('')+'</div><section class="panel setup-panel"><div class="panel-heading"><div><p class="eyebrow">STEP '+setupStep+' OF 4</p><h2>'+labels[setupStep-1]+'</h2><p>'+['Enter the official name of your school.','Choose the academic structure.','List the classes your school operates.','Review the details before finishing.'][setupStep-1]+'</p></div></div><div class="setup-step-body">'+body+'</div><div class="setup-actions">'+(setupStep>1?'<button class="secondary-button" id="setupBack">Back</button>':'<span></span>')+'<button class="primary-button" id="setupNext">'+(setupStep===4?'Finish setup':'Continue')+'</button></div></section><footer class="page-footer"><span>© 2026 ClassBridge</span><span>School setup preview · Nigeria</span></footer>';
 document.getElementById("setupBack")?.addEventListener("click",()=>{captureSetup();setupStep--;renderSchoolSetupWizard();});
 document.getElementById("setupNext").addEventListener("click",()=>{if(!captureSetup())return;if(setupStep<4){setupStep++;renderSchoolSetupWizard();return;}schoolSettingsDraft.name=setupDraft.name;schoolSettingsDraft.session=setupDraft.session;document.querySelector(".school-name strong").textContent=setupDraft.name;notify("School setup completed in this demo session only.");showPage("settings");});
}
function captureSetup(){
 if(setupStep===1){const x=document.getElementById("setupName");if(!x.reportValidity())return false;setupDraft.name=x.value.trim();}
 if(setupStep===2){setupDraft.session=document.getElementById("setupSession").value;setupDraft.level=document.getElementById("setupLevel").value;setupDraft.terms=document.getElementById("setupTerms").value;}
 if(setupStep===3){setupDraft.classes=document.getElementById("setupClasses").value.trim();if(!setupDraft.classes){notify("Enter at least one class.");return false;}}
 return true;
}

function showPage(page) {
  if (page === "overview") {
    window.location.hash = "";
    window.location.reload();
    return;
  }
  document.querySelectorAll(".nav-link[data-page]").forEach(button => {
    button.classList.toggle("active", button.dataset.page === page);
  });
  sidebar.classList.remove("open");
  if (page === "setup") {
    breadcrumbPage.textContent = "School setup";
    renderSchoolSetupWizard();
    window.location.hash = page;
    return;
  }
  if (page === "settings") {
    breadcrumbPage.textContent = "School settings";
    renderSchoolSettings();
    window.location.hash = page;
    return;
  }
  if (page === "students") {
    breadcrumbPage.textContent = "Students";
    renderStudents();
    window.location.hash = page;
    return;
  }
  if (page === "classes") {
    breadcrumbPage.textContent = "Classes & subjects";
    renderClasses();
    window.location.hash = page;
    return;
  }
  if (page === "staff") {
    breadcrumbPage.textContent = "Staff Management";
    renderStaffModule();
    window.location.hash = page;
    return;
  }
  if (page === "attendance") {
    breadcrumbPage.textContent = "Attendance Management";
    renderAttendance();
    window.location.hash = page;
    return;
  }
  if (page === "assessments") {
    breadcrumbPage.textContent = "Assessment Management";
    renderAssessments();
    window.location.hash = page;
    return;
  }
  if (page === "results") {
    breadcrumbPage.textContent = "Results & Score Entry";
    renderResults();
    window.location.hash = page;
    return;
  }
  if (page === "reports") { breadcrumbPage.textContent = "Report Cards"; renderReports(); window.location.hash = page; return; }
  const details = pageDetails[page];
  if (!details) return;
  breadcrumbPage.textContent = details[0];
  pageContent.innerHTML = `
    <div class="page-heading">
      <div><p class="eyebrow">GREENFIELD SCHOOL · DEMO WORKSPACE</p><h1>${details[0]}</h1><p class="subheading">${details[1]}</p></div>
      <button class="primary-button" id="moduleAction">＋ <span>Coming soon</span></button>
    </div>
    <div class="notice"><span class="notice-symbol">i</span><span><strong>Demo workspace</strong> — this screen is a frontend preview. No student or staff records are stored or changed.</span></div>
    <div class="empty-state"><span>${details[2]}</span><h2>${details[3]}</h2><p>${details[4]}</p><button class="primary-button" id="backOverview">← Back to overview</button></div>
    <footer class="page-footer"><span>© 2026 ClassBridge</span><span>Built for better school administration <b>•</b> Nigeria</span></footer>`;
  window.location.hash = page;
  document.getElementById("backOverview").addEventListener("click", () => showPage("overview"));
  document.getElementById("moduleAction").addEventListener("click", () => notify("This module is not connected yet."));
}

document.querySelectorAll("[data-page]").forEach(button => {
  button.addEventListener("click", () => showPage(button.dataset.page));
});
document.querySelectorAll("[data-go]").forEach(button => {
  button.addEventListener("click", () => showPage(button.dataset.go));
});
document.getElementById("menuButton").addEventListener("click", () => sidebar.classList.toggle("open"));
document.getElementById("quickAction").addEventListener("click", () => notify("Choose a module from the navigation to continue."));
document.getElementById("helpButton").addEventListener("click", () => notify("Support information will be added before the pilot."));
document.getElementById("dismissNotice").addEventListener("click", () => document.querySelector(".notice")?.remove());
document.getElementById("sessionSelect").addEventListener("change", event => notify(`Showing the ${event.target.value} demo view.`));

if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
}
