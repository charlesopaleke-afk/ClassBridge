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

const classOptions = ["Nursery 1 A", "Nursery 2 A", "Primary 1 A", "Primary 2 A", "Primary 3 A", "Primary 4 Blue", "Primary 5 A", "Primary 6 A", "JSS 1 A", "JSS 2 A", "JSS 3 A", "SSS 1 A"];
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

function renderStudentRows() {
  const query = studentFilter.query.trim().toLowerCase();
  const visible = students.filter(student => {
    const matchesQuery = !query || [studentName(student), student.admission, student.className].join(" ").toLowerCase().includes(query);
    const matchesClass = studentFilter.className === "all" || student.className === studentFilter.className;
    const matchesStatus = studentFilter.status === "all" || student.status === studentFilter.status;
    return matchesQuery && matchesClass && matchesStatus;
  });
  const body = document.getElementById("studentRows");
  const count = document.getElementById("studentCount");
  const empty = document.getElementById("studentEmpty");
  if (!body) return;
  count.textContent = `Showing ${visible.length} of ${students.length} demo records`;
  body.innerHTML = visible.map(student => `
    <tr>
      <td><div class="student-identity"><span class="student-avatar">${escapeHTML(studentInitials(student))}</span><span><strong>${escapeHTML(studentName(student))}</strong><small>${escapeHTML(student.admission)}</small></span></div></td>
      <td>${escapeHTML(student.className)}</td>
      <td><span class="status-pill status-${escapeHTML(student.status)}">${escapeHTML(statusLabel(student.status))}</span></td>
      <td>${student.dob ? escapeHTML(new Date(student.dob + "T00:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })) : "—"}</td>
      <td><button class="row-action" type="button" data-student-id="${escapeHTML(student.id)}" aria-label="View ${escapeHTML(studentName(student))}">View</button></td>
    </tr>`).join("");
  empty.hidden = visible.length > 0;
  document.getElementById("studentTableWrap").hidden = visible.length === 0;
}

function openStudentDialog() {
  const dialog = document.getElementById("studentDialog");
  document.getElementById("studentForm").reset();
  const nextNumber = String(241 + students.length).padStart(4, "0");
  document.getElementById("admissionNumber").value = `GS-2026-${nextNumber}`;
  dialog.showModal();
  document.getElementById("firstName").focus();
}

function renderStudents() {
  pageContent.innerHTML = `
    <div class="page-heading">
      <div><p class="eyebrow">GREENFIELD SCHOOL · DEMO WORKSPACE</p><h1>Students</h1><p class="subheading">Manage learner profiles, admission details and class placement.</p></div>
      <button class="primary-button" id="addStudentButton">＋ <span>Register student</span></button>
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
        <label class="filter-label"><span>Status</span><select id="statusFilter"><option value="all">All statuses</option><option value="active">Active</option><option value="withdrawn">Withdrawn</option><option value="graduated">Graduated</option><option value="transferred">Transferred</option><option value="archived">Archived</option></select></label>
      </div>
      <div class="table-scroll" id="studentTableWrap"><table class="student-table"><thead><tr><th>Student</th><th>Class / arm</th><th>Status</th><th>Date of birth</th><th></th></tr></thead><tbody id="studentRows"></tbody></table></div>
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
    </dialog>`;
  studentFilter = { query: "", className: "all", status: "all" };
  renderStudentRows();
  document.getElementById("addStudentButton").addEventListener("click", openStudentDialog);
  document.getElementById("studentSearch").addEventListener("input", event => {
    studentFilter.query = event.target.value;
    renderStudentRows();
  });
  document.getElementById("classFilter").addEventListener("change", event => {
    studentFilter.className = event.target.value;
    renderStudentRows();
  });
  document.getElementById("statusFilter").addEventListener("change", event => {
    studentFilter.status = event.target.value;
    renderStudentRows();
  });
  document.getElementById("clearStudentFilters").addEventListener("click", () => {
    studentFilter = { query: "", className: "all", status: "all" };
    document.getElementById("studentSearch").value = "";
    document.getElementById("classFilter").value = "all";
    document.getElementById("statusFilter").value = "all";
    renderStudentRows();
  });
  document.getElementById("studentRows").addEventListener("click", event => {
    const button = event.target.closest("[data-student-id]");
    if (!button) return;
    const student = students.find(item => item.id === button.dataset.studentId);
    if (student) notify(`${studentName(student)} · ${student.admission} · ${student.className}`);
  });
  const dialog = document.getElementById("studentDialog");
  document.getElementById("closeStudentDialog").addEventListener("click", () => dialog.close());
  document.getElementById("cancelStudentDialog").addEventListener("click", () => dialog.close());
  document.getElementById("studentForm").addEventListener("submit", event => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    const admission = document.getElementById("admissionNumber").value.trim();
    const error = document.getElementById("studentFormError");
    if (students.some(item => item.admission.toLowerCase() === admission.toLowerCase())) {
      error.textContent = "That admission number is already in use in this demo register.";
      error.hidden = false;
      document.getElementById("admissionNumber").focus();
      return;
    }
    const first = document.getElementById("firstName").value.trim();
    const last = document.getElementById("lastName").value.trim();
    if (!first || !last || !admission) {
      error.textContent = "Please complete all required fields.";
      error.hidden = false;
      return;
    }
    students.unshift({
      id: `demo-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,
      admission,
      first,
      middle: document.getElementById("middleName").value.trim(),
      last,
      className: document.getElementById("studentClass").value,
      status: "active",
      dob: document.getElementById("dateOfBirth").value
    });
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
    return cls && subject ? `<tr><td>${escapeHTML(cls.name)} ${escapeHTML(cls.arm)}</td><td>${escapeHTML(subject.name)}</td><td>${escapeHTML(item.session)}</td></tr>` : "";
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
        <button class="primary-button" type="submit">＋ Assign subject</button>
      </form>
      <div class="table-scroll"><table class="student-table academic-table"><thead><tr><th>Class / arm</th><th>Subject</th><th>Session</th></tr></thead><tbody id="academicMappingRows">${mappingRows || '<tr><td colspan="3">No subject assignments for this session yet.</td></tr>'}</tbody></table></div>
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
      return c && s ? `<tr><td>${escapeHTML(c.name)} ${escapeHTML(c.arm)}</td><td>${escapeHTML(s.name)}</td><td>${escapeHTML(item.session)}</td></tr>` : "";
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
    if (demoAssignments.some(a => a.classId === classId && a.subjectId === subjectId && a.session === academicSession)) {
      notify("That subject is already assigned to this class for the selected session."); return;
    }
    demoAssignments.push({ id:`a-demo-${demoAssignments.length+1}`, classId, subjectId, session:academicSession });
    renderClasses(); notify("Subject assigned for this demo session only.");
  });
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
