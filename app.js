const pageContent = document.getElementById("pageContent");
const breadcrumbPage = document.getElementById("breadcrumbPage");
const sidebar = document.getElementById("sidebar");
const toast = document.getElementById("toast");

const pageDetails = {
  students: ["Students", "Manage learner profiles, enrolment and parent links.", "♙", "Student records are being prepared", "The student register will include admission details, class placement, guardian contacts and verified parent links."],
  staff: ["Staff", "Manage teaching and non-teaching staff.", "♧", "Staff directory is coming next", "The staff module will support profiles, roles, class responsibilities and teacher assignments."],
  classes: ["Classes & subjects", "Set up your school structure and subject offerings.", "▤", "Academic structure is being prepared", "Configure school levels, classes, arms, subjects and class-subject mappings for each academic session."],
  attendance: ["Attendance", "Record and review daily learner attendance.", "◷", "Attendance workspace is coming next", "The attendance module will support class registers, present/absent/late states and daily summaries."],
  assessments: ["Assessments", "Configure tests, examinations and grading rules.", "▧", "Assessment setup is being prepared", "Set assessment components, maximum scores and school-approved grading schemes before score entry begins."],
  results: ["Results", "Track score entry, review, approval and publication.", "▥", "Results workflow is being prepared", "Teachers will enter scores; authorized school leaders will review and approve; school administrators will publish versioned results."],
  reports: ["Reports", "View school summaries and academic reports.", "▨", "Reports centre is coming next", "Generate school-level summaries and, when the result workflow is connected, downloadable learner report cards."],
  settings: ["School settings", "Manage your school profile and academic calendar.", "⚙", "School configuration is coming next", "School identity, academic sessions, terms, grading preferences and access memberships will be managed here."]
};

function notify(message) {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(notify.timer);
  notify.timer = setTimeout(() => toast.classList.remove("show"), 2600);
}

function showPage(page) {
  if (page === "overview") {
    window.location.hash = "";
    window.location.reload();
    return;
  }
  const details = pageDetails[page];
  if (!details) return;
  document.querySelectorAll(".nav-link[data-page]").forEach(button => {
    button.classList.toggle("active", button.dataset.page === page);
  });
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
  sidebar.classList.remove("open");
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
document.getElementById("dismissNotice").addEventListener("click", () => document.querySelector(".notice").remove());
document.getElementById("sessionSelect").addEventListener("change", event => notify(`Showing the ${event.target.value} demo view.`));

if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
}
