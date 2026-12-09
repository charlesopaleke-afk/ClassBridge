const root = document.documentElement;

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

async function api(path, options = {}) {
  const headers = new Headers(options.headers || {});
  if (options.body !== undefined) headers.set("content-type", "application/json");
  const response = await fetch(path, {
    ...options,
    headers,
    credentials: "same-origin",
    cache: "no-store",
    body: options.body === undefined ? undefined : JSON.stringify(options.body)
  });
  const body = await response.json().catch(() => ({}));
  return { response, body };
}

function showPage(content) {
  document.body.innerHTML = content;
}

function portalShell(content) {
  return `
    <main class="auth-portal">
      <section class="auth-card">
        <a class="auth-brand" href="/" aria-label="ClassBridge home">
          <span class="auth-brand-mark">C</span>
          <span><strong>ClassBridge</strong><small>School management</small></span>
        </a>
        ${content}
        <p class="auth-footnote">Secure school workspace · Built for Nigerian schools</p>
      </section>
    </main>`;
}

function message(text, kind = "error") {
  const node = document.querySelector("[data-auth-message]");
  if (!node) return;
  node.textContent = text;
  node.className = "auth-message " + kind;
  node.hidden = false;
}

function authForm(mode, notice = "") {
  const signup = mode === "signup";
  showPage(portalShell(`
    <div class="auth-intro">
      <p class="auth-eyebrow">YOUR SCHOOL, CONNECTED</p>
      <h1>${signup ? "Create your account" : "Welcome back"}</h1>
      <p>${signup ? "Create an administrator account to set up your school workspace." : "Sign in to continue to your school workspace."}</p>
    </div>
    ${notice ? `<p class="auth-message success" role="status">${escapeHTML(notice)}</p>` : ""}
    <form id="authForm" class="auth-form">
      ${signup ? '<label>Full name<input name="name" autocomplete="name" maxlength="160" required></label>' : ""}
      <label>Email address<input name="email" type="email" autocomplete="email" maxlength="254" required></label>
      <label>Password<input name="password" type="password" autocomplete="${signup ? "new-password" : "current-password"}" minlength="8" required></label>
      ${signup ? '<p class="auth-hint">We will send a verification link before you can access your school workspace.</p>' : '<button type="button" class="auth-link" id="forgotPassword">Forgot password?</button>'}
      <p class="auth-message" data-auth-message role="alert" hidden></p>
      <button class="auth-submit" type="submit">${signup ? "Create account" : "Sign in"}</button>
    </form>
    <p class="auth-switch">${signup ? "Already have an account?" : "New to ClassBridge?"}
      <button type="button" class="auth-link" id="switchAuth">${signup ? "Sign in" : "Create an account"}</button>
    </p>
  `));
  document.getElementById("switchAuth").addEventListener("click", () => renderAuth(signup ? "signin" : "signup"));
  document.getElementById("authForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const button = event.currentTarget.querySelector(".auth-submit");
    button.disabled = true;
    button.textContent = signup ? "Creating account…" : "Signing in…";
    const payload = {
      email: String(form.get("email") || "").trim(),
      password: String(form.get("password") || "")
    };
    if (signup) payload.name = String(form.get("name") || "").trim();
    try {
      const result = await api(signup ? "/api/auth/sign-up/email" : "/api/auth/sign-in/email", {
        method: "POST",
        body: { ...payload, callbackURL: location.origin + "/" }
      });
      if (!result.response.ok) {
        message(authError(result.body, result.response.status));
        return;
      }
      if (signup) {
        renderAuth("signin", "Account created. Check your email and verify your address before signing in.");
      } else {
        await loadWorkspace();
      }
    } catch {
      message("We could not reach ClassBridge. Check your connection and try again.");
    } finally {
      if (document.body.contains(button)) {
        button.disabled = false;
        button.textContent = signup ? "Create account" : "Sign in";
      }
    }
  });
  document.getElementById("forgotPassword")?.addEventListener("click", async () => {
    const email = document.querySelector('#authForm input[name="email"]').value.trim();
    if (!email) {
      message("Enter your email address first.");
      return;
    }
    const button = document.getElementById("forgotPassword");
    button.disabled = true;
    try {
      const result = await api("/api/auth/request-password-reset", {
        method: "POST",
        body: { email, redirectTo: location.origin + "/?reset-password" }
      });
      if (!result.response.ok) message(authError(result.body, result.response.status));
      else message("If an account exists for that address, password-reset instructions have been sent.", "success");
    } catch {
      message("We could not reach ClassBridge. Please try again.");
    } finally {
      button.disabled = false;
    }
  });
}

function authError(body, status) {
  if (body?.code === "EMAIL_NOT_VERIFIED" || body?.code === "email_not_verified") {
    return "Please verify your email address using the link we sent you.";
  }
  if (status === 429) return "Too many attempts. Wait a little and try again.";
  if (status === 401) return "The email or password is incorrect.";
  if (status === 409) return "An account may already exist with this email address. Try signing in.";
  if (status >= 500) return "ClassBridge is temporarily unavailable. Please try again shortly.";
  return "We could not complete that request. Check your details and try again.";
}

function renderAuth(mode = "signin", notice = "") {
  authForm(mode, notice);
}

function renderResetPassword(token) {
  showPage(portalShell(`
    <div class="auth-intro">
      <p class="auth-eyebrow">ACCOUNT SECURITY</p>
      <h1>Choose a new password</h1>
      <p>Use a strong password you have not used on another website.</p>
    </div>
    <form id="resetForm" class="auth-form">
      <label>New password<input name="newPassword" type="password" minlength="8" maxlength="128" autocomplete="new-password" required></label>
      <label>Confirm new password<input name="confirmPassword" type="password" minlength="8" maxlength="128" autocomplete="new-password" required></label>
      <p class="auth-message" data-auth-message role="alert" hidden></p>
      <button class="auth-submit" type="submit">Reset password</button>
    </form>
  `));
  document.getElementById("resetForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = String(form.get("newPassword") || "");
    const confirmation = String(form.get("confirmPassword") || "");
    if (password !== confirmation) {
      message("The passwords do not match.");
      return;
    }
    const button = event.currentTarget.querySelector(".auth-submit");
    button.disabled = true;
    try {
      const result = await api("/api/auth/reset-password", {
        method: "POST",
        body: { token, newPassword: password }
      });
      if (!result.response.ok) {
        message(result.response.status === 400 || result.response.status === 401
          ? "This reset link is invalid or has expired. Request a new one."
          : authError(result.body, result.response.status));
        return;
      }
      renderAuth("signin", "Your password has been reset. Sign in with your new password.");
    } catch {
      message("We could not reach ClassBridge. Please try again.");
    } finally {
      if (document.body.contains(button)) button.disabled = false;
    }
  });
}

function renderUnavailable(text) {
  showPage(portalShell(`
    <div class="auth-intro">
      <p class="auth-eyebrow">PREVIEW CONFIGURATION</p>
      <h1>Sign-in is not ready yet</h1>
      <p>${escapeHTML(text)}</p>
    </div>
    <p class="auth-message warning" role="status">Your account and school data are not being changed.</p>
  `));
}

function renderSchoolCreate(user) {
  showPage(portalShell(`
    <div class="auth-intro">
      <p class="auth-eyebrow">FIRST-TIME SCHOOL SETUP</p>
      <h1>Create your school workspace</h1>
      <p>Signed in as ${escapeHTML(user.email)}. Add your school's details to begin.</p>
    </div>
    <form id="schoolForm" class="auth-form">
      <label>Official school name<input name="name" maxlength="160" required placeholder="e.g. Bright Future Academy"></label>
      <label>School web address / slug<input name="slug" maxlength="64" required placeholder="bright-future-academy" pattern="[a-z0-9]+(?:-[a-z0-9]+)*"></label>
      <label>School address <span class="auth-optional">Optional</span><input name="address" maxlength="300"></label>
      <label>School contact email <span class="auth-optional">Optional</span><input name="contactEmail" type="email" maxlength="254"></label>
      <label>School contact phone <span class="auth-optional">Optional</span><input name="contactPhone" maxlength="32"></label>
      <p class="auth-message" data-auth-message role="alert" hidden></p>
      <button class="auth-submit" type="submit">Create school workspace</button>
    </form>
    <button type="button" class="auth-link auth-signout" id="signOut">Sign out</button>
  `));
  const name = document.querySelector('#schoolForm input[name="name"]');
  const slug = document.querySelector('#schoolForm input[name="slug"]');
  name.addEventListener("input", () => {
    if (!slug.dataset.edited) slug.value = name.value.toLowerCase().normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 64);
  });
  slug.addEventListener("input", () => { slug.dataset.edited = "true"; });
  document.getElementById("schoolForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const payload = Object.fromEntries(["name", "slug", "address", "contactEmail", "contactPhone"]
      .map(key => [key, String(form.get(key) || "").trim()]).filter(([, value]) => value));
    const button = event.currentTarget.querySelector(".auth-submit");
    button.disabled = true;
    try {
      const result = await api("/api/schools", { method: "POST", body: payload });
      if (!result.response.ok) {
        message(result.body?.error === "verified_account_required"
          ? "Verify your email address before creating a school."
          : authError(result.body, result.response.status));
        return;
      }
      await loadWorkspace();
    } catch {
      message("We could not reach ClassBridge. Please try again.");
    } finally {
      button.disabled = false;
    }
  });
  document.getElementById("signOut").addEventListener("click", signOut);
}

async function signOut() {
  try { await api("/api/auth/sign-out", { method: "POST", body: {} }); } catch {}
  location.reload();
}

async function loadWorkspace() {
  const result = await api("/api/me/schools");
  if (result.response.status === 404) {
    renderUnavailable("The authenticated school-discovery API is not available in this preview yet.");
    return;
  }
  if (!result.response.ok) {
    renderUnavailable(result.response.status === 503
      ? "School records are temporarily unavailable. Please try again later."
      : "Your session could not be verified. Sign in again.");
    return;
  }
  const schools = Array.isArray(result.body.schools) ? result.body.schools : [];
  const session = await api("/api/auth/get-session");
  const user = session.body?.user || {};
  if (!schools.length) {
    renderSchoolCreate(user);
    return;
  }
  renderSchools(user, schools);
}

function renderSchools(user, schools) {
  showPage(portalShell(`
    <div class="auth-intro">
      <p class="auth-eyebrow">YOUR WORKSPACES</p>
      <h1>Select a school</h1>
      <p>Signed in as ${escapeHTML(user.email || "your account")}. Choose a school to continue.</p>
    </div>
    <div class="school-choice-list">
      ${schools.map(school => `
        <button class="school-choice" type="button" data-school-id="${escapeHTML(school.id)}">
          <span class="school-choice-mark">${escapeHTML(String(school.name || "S").slice(0, 1).toUpperCase())}</span>
          <span><strong>${escapeHTML(school.name)}</strong><small>${escapeHTML(school.role.replaceAll("_", " "))}</small></span>
          <b>›</b>
        </button>`).join("")}
    </div>
    <p class="auth-message" data-auth-message role="alert" hidden></p>
    <button type="button" class="auth-link auth-signout" id="signOut">Sign out</button>
  `));
  document.querySelectorAll("[data-school-id]").forEach(button => {
    button.addEventListener("click", () => loadStudents(button.dataset.schoolId, schools.find(s => s.id === button.dataset.schoolId)));
  });
  document.getElementById("signOut").addEventListener("click", signOut);
}

async function loadStudents(schoolId, school) {
  const canManageStudents = ["school_admin", "principal"].includes(school?.role);
  showPage(portalShell(`
    <div class="auth-intro">
      <p class="auth-eyebrow">SCHOOL WORKSPACE · ${escapeHTML(school?.role?.replaceAll("_", " ") || "")}</p>
      <h1>${escapeHTML(school?.name || "School")}</h1>
      <p>Loading the live student register from your school's database…</p>
    </div>
  `));
  const load = async () => {
    const result = await api("/api/schools/" + encodeURIComponent(schoolId) + "/students?limit=50&offset=0");
    if (!result.response.ok) {
      renderUnavailable(result.response.status === 403
        ? "Your current role does not have permission to view the student register."
        : "The student register is temporarily unavailable.");
      return null;
    }
    return Array.isArray(result.body.students) ? result.body.students : [];
  };
  let students = await load();
  if (!students) return;

  const render = () => {
    const query = document.getElementById("studentSearch")?.value.trim().toLowerCase() || "";
    const visible = students.filter(student => [
      student.admission_number, student.first_name, student.middle_name, student.last_name
    ].filter(Boolean).join(" ").toLowerCase().includes(query));
    const rows = visible.map(student => `
      <tr>
        <td>${escapeHTML(student.admission_number)}</td>
        <td>${escapeHTML([student.first_name, student.middle_name, student.last_name].filter(Boolean).join(" "))}</td>
        <td>${student.date_of_birth ? escapeHTML(new Date(student.date_of_birth + "T00:00:00").toLocaleDateString("en-GB")) : "—"}</td>
        <td><span class="connected-status">${escapeHTML(student.status)}</span></td>
      </tr>`).join("");
    const body = document.getElementById("liveStudentRows");
    const empty = document.getElementById("liveStudentEmpty");
    if (body) body.innerHTML = rows;
    if (empty) empty.hidden = visible.length > 0;
    const count = document.getElementById("liveStudentCount");
    if (count) count.textContent = `${visible.length} shown · ${students.length} loaded from D1 (maximum 50 in this view)`;
  };

  showPage(portalShell(`
    <div class="auth-intro">
      <p class="auth-eyebrow">SCHOOL WORKSPACE · ${escapeHTML(school?.role?.replaceAll("_", " ") || "")}</p>
      <h1>${escapeHTML(school?.name || "School")}</h1>
      <p>Live student register · Records are read from your school's D1 database.</p>
    </div>
    <div class="connected-toolbar">
      <span id="liveStudentCount">${students.length} student record${students.length === 1 ? "" : "s"} loaded</span>
      <button type="button" class="auth-link" id="changeSchool">Change school</button>
    </div>
    <label class="auth-search-label">Search students
      <input id="studentSearch" type="search" placeholder="Name or admission number" autocomplete="off">
    </label>
    ${canManageStudents ? `
      <details class="live-student-create">
        <summary>＋ Register a student</summary>
        <form id="liveStudentForm" class="auth-form">
          <label>Admission number<input name="admissionNumber" maxlength="40" required placeholder="e.g. BFA/2026/001"></label>
          <div class="auth-form-row">
            <label>First name<input name="firstName" maxlength="80" required autocomplete="given-name"></label>
            <label>Last name<input name="lastName" maxlength="80" required autocomplete="family-name"></label>
          </div>
          <label>Middle name <span class="auth-optional">Optional</span><input name="middleName" maxlength="80" autocomplete="additional-name"></label>
          <label>Date of birth <span class="auth-optional">Optional</span><input name="dateOfBirth" type="date" max="${new Date().toISOString().slice(0, 10)}"></label>
          <p class="auth-hint">This creates the learner's permanent student record in this school's database. Class placement and session enrolment will be added through the academic setup workflow.</p>
          <p class="auth-message" data-auth-message role="alert" hidden></p>
          <button class="auth-submit" type="submit">Save student record</button>
        </form>
      </details>` : ""}
    <div class="connected-table-wrap">
      <table class="connected-table">
        <thead><tr><th>Admission no.</th><th>Student</th><th>Date of birth</th><th>Status</th></tr></thead>
        <tbody id="liveStudentRows"></tbody>
      </table>
    </div>
    <div class="auth-empty" id="liveStudentEmpty" hidden>No matching student records. Register a learner or change your search.</div>
    <p class="auth-hint">This register is connected to the authenticated school API. Access is checked against your active school membership on every request.</p>
    <button type="button" class="auth-link auth-signout" id="signOut">Sign out</button>
  `));
  render();
  document.getElementById("studentSearch").addEventListener("input", render);

  document.getElementById("liveStudentForm")?.addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    const data = new FormData(form);
    const payload = {
      admissionNumber: String(data.get("admissionNumber") || "").trim(),
      firstName: String(data.get("firstName") || "").trim(),
      lastName: String(data.get("lastName") || "").trim()
    };
    const middleName = String(data.get("middleName") || "").trim();
    const dateOfBirth = String(data.get("dateOfBirth") || "").trim();
    if (middleName) payload.middleName = middleName;
    if (dateOfBirth) payload.dateOfBirth = dateOfBirth;
    const button = form.querySelector(".auth-submit");
    button.disabled = true;
    button.textContent = "Saving to school database…";
    const messageNode = form.querySelector("[data-auth-message]");
    try {
      const result = await api("/api/schools/" + encodeURIComponent(schoolId) + "/students", {
        method: "POST",
        body: payload
      });
      if (!result.response.ok) {
        const text = result.body?.error === "permission_denied"
          ? "Your role cannot register students."
          : result.response.status === 409
            ? "That admission number is already in use, or the record could not be saved."
            : result.response.status === 400
              ? "Check the student details and date of birth, then try again."
              : "The student record could not be saved. Please try again.";
        messageNode.textContent = text;
        messageNode.className = "auth-message error";
        messageNode.hidden = false;
        return;
      }
      const saved = result.body?.student;
      if (saved) students.unshift(saved);
      form.reset();
      messageNode.hidden = true;
      document.querySelector(".live-student-create")?.removeAttribute("open");
      render();
      const count = document.getElementById("liveStudentCount");
      if (count) count.textContent = "Student saved successfully · " + students.length + " records loaded";
    } catch {
      messageNode.textContent = "We could not reach ClassBridge. Check your connection and try again.";
      messageNode.className = "auth-message error";
      messageNode.hidden = false;
    } finally {
      button.disabled = false;
      button.textContent = "Save student record";
    }
  });

  document.getElementById("changeSchool").addEventListener("click", async () => {
    const current = await api("/api/me/schools");
    if (current.response.ok) {
      const session = await api("/api/auth/get-session");
      renderSchools(session.body?.user || {}, current.body.schools || []);
    }
  });
  document.getElementById("signOut").addEventListener("click", signOut);
}

async function initialize() {
  const params = new URLSearchParams(location.search);
  const resetToken = params.get("token");
  if (resetToken) {
    renderResetPassword(resetToken);
    return;
  }
  if (params.has("error")) {
    renderAuth("signin", "That email link could not be verified. It may have expired; request a new link.");
    return;
  }
  try {
    const result = await api("/api/auth/get-session");
    if (result.response.status === 404 || result.response.status >= 500) {
      // Authentication is disabled or temporarily unavailable in preview.
      // Keep the clearly labelled demo shell usable; authenticated APIs remain fail-closed.
      return;
    }
    if (!result.response.ok) {
      renderUnavailable("We could not check the sign-in service. Please refresh later.");
      return;
    }
    if (result.body?.user) await loadWorkspace();
    else renderAuth("signin");
  } catch {
    // A missing proxy or an offline preview should not erase the existing demo.
    return;
  }
}

root.classList.add("classbridge-auth-checking");
initialize().finally(() => root.classList.remove("classbridge-auth-checking"));
