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
  showPage(portalShell(`
    <div class="auth-intro"><p class="auth-eyebrow">SCHOOL WORKSPACE</p><h1>${escapeHTML(school?.name || "School")}</h1><p>Loading student register…</p></div>
  `));
  const result = await api("/api/schools/" + encodeURIComponent(schoolId) + "/students?limit=50&offset=0");
  if (!result.response.ok) {
    renderUnavailable(result.response.status === 403
      ? "Your current role does not have permission to view the student register."
      : "The student register is temporarily unavailable.");
    return;
  }
  const students = Array.isArray(result.body.students) ? result.body.students : [];
  showPage(portalShell(`
    <div class="auth-intro">
      <p class="auth-eyebrow">SCHOOL WORKSPACE · ${escapeHTML(school?.role?.replaceAll("_", " ") || "")}</p>
      <h1>${escapeHTML(school?.name || "School")}</h1>
      <p>Student register · First 50 records</p>
    </div>
    <div class="connected-toolbar">
      <span>${students.length} student record${students.length === 1 ? "" : "s"}</span>
      <span><button type="button" class="auth-link" id="openClasses">Classes &amp; subjects</button> · <button type="button" class="auth-link" id="changeSchool">Change school</button></span>
    </div>
    ${students.length ? `
      <div class="connected-table-wrap"><table class="connected-table">
        <thead><tr><th>Admission no.</th><th>Student</th><th>Status</th></tr></thead>
        <tbody>${students.map(student => `
          <tr><td>${escapeHTML(student.admission_number)}</td>
          <td>${escapeHTML([student.first_name, student.middle_name, student.last_name].filter(Boolean).join(" "))}</td>
          <td><span class="connected-status">${escapeHTML(student.status)}</span></td></tr>`).join("")}</tbody>
      </table></div>` : '<div class="auth-empty">No student records have been added to this school yet.</div>'}
    <p class="auth-hint">This connected preview is read-only. Student registration and other write actions will be enabled after the school setup and permissions workflow is validated.</p>
    <button type="button" class="auth-link auth-signout" id="signOut">Sign out</button>
  `));
  document.getElementById("openClasses").addEventListener("click", () => loadClasses(schoolId, school));
  document.getElementById("changeSchool").addEventListener("click", async () => {
    const current = await api("/api/me/schools");
    if (current.response.ok) {
      const session = await api("/api/auth/get-session");
      renderSchools(session.body?.user || {}, current.body.schools || []);
    }
  });
  document.getElementById("signOut").addEventListener("click", signOut);
}

const MANAGER_ROLES = new Set(["school_admin", "principal"]);

async function loadClasses(schoolId, school, notice = "") {
  const base = "/api/schools/" + encodeURIComponent(schoolId);
  showPage(portalShell(`
    <div class="auth-intro"><p class="auth-eyebrow">SCHOOL WORKSPACE</p><h1>${escapeHTML(school?.name || "School")}</h1><p>Loading classes and subjects…</p></div>
  `));
  const [classes, subjects] = await Promise.all([api(base + "/classes"), api(base + "/subjects")]);
  if (!classes.response.ok || !subjects.response.ok) {
    renderUnavailable(classes.response.status === 403
      ? "Your current role does not have permission to view classes and subjects."
      : "Classes and subjects are temporarily unavailable.");
    return;
  }
  const classList = Array.isArray(classes.body.classes) ? classes.body.classes : [];
  const subjectList = Array.isArray(subjects.body.subjects) ? subjects.body.subjects : [];
  const canManage = MANAGER_ROLES.has(school?.role);
  const needsSetup = !classList.length && !subjectList.length;
  showPage(portalShell(`
    <div class="auth-intro">
      <p class="auth-eyebrow">CLASSES &amp; SUBJECTS</p>
      <h1>${escapeHTML(school?.name || "School")}</h1>
      <p>${classList.length} class${classList.length === 1 ? "" : "es"} · ${subjectList.length} subject${subjectList.length === 1 ? "" : "s"}</p>
    </div>
    ${notice ? `<p class="auth-message success" role="status">${escapeHTML(notice)}</p>` : ""}
    <div class="connected-toolbar">
      <button type="button" class="auth-link" id="backToStudents">‹ Student register</button>
      <button type="button" class="auth-link" id="signOut">Sign out</button>
    </div>
    ${needsSetup ? `
      <div class="auth-empty">
        <p>${canManage
          ? "This school has no classes or subjects yet. Set up the standard Nigerian structure in one step: Nursery 1–3, Primary 1–6, JSS 1–3 and SSS 1–3 (each with arm A), a standard subject list, and the current academic session with its three terms. You can edit everything afterwards."
          : "No classes or subjects have been set up yet. A school administrator or principal can do this."}</p>
        ${canManage ? '<button class="auth-submit" type="button" id="runSetup">Set up Nigerian school structure</button>' : ""}
        <p class="auth-message" data-auth-message role="alert" hidden></p>
      </div>` : `
      <div class="connected-table-wrap"><table class="connected-table">
        <thead><tr><th>Level</th><th>Class</th><th>Arms</th></tr></thead>
        <tbody>${classList.map(item => `
          <tr><td>${escapeHTML(item.level)}</td><td>${escapeHTML(item.name)}</td>
          <td>${(item.arms || []).map(arm => `<span class="connected-status">${escapeHTML(arm.name)}</span>`).join(" ") || "—"}</td></tr>`).join("")}</tbody>
      </table></div>
      <div class="connected-table-wrap"><table class="connected-table">
        <thead><tr><th>Code</th><th>Subject</th><th>Level</th></tr></thead>
        <tbody>${subjectList.map(item => `
          <tr><td>${escapeHTML(item.code || "—")}</td><td>${escapeHTML(item.name)}</td><td>${escapeHTML(item.level || "All levels")}</td></tr>`).join("")}</tbody>
      </table></div>
      <p class="auth-hint">Adding and editing individual classes, arms and subjects is available through the API and will be added to this screen next.</p>`}
  `));
  document.getElementById("backToStudents").addEventListener("click", () => loadStudents(schoolId, school));
  document.getElementById("signOut").addEventListener("click", signOut);
  document.getElementById("runSetup")?.addEventListener("click", async event => {
    const button = event.currentTarget;
    button.disabled = true;
    button.textContent = "Setting up…";
    try {
      const result = await api(base + "/academic-setup", { method: "POST", body: {} });
      if (!result.response.ok) {
        message(result.response.status === 403
          ? "Only a school administrator or principal can run this setup."
          : "Setup could not be completed. Please try again.");
        return;
      }
      await loadClasses(schoolId, school, "School structure created for the " + result.body.academicSession + " academic session.");
    } catch {
      message("We could not reach ClassBridge. Please try again.");
    } finally {
      if (document.body.contains(button)) {
        button.disabled = false;
        button.textContent = "Set up Nigerian school structure";
      }
    }
  });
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
