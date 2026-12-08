import { getMigrations } from "better-auth/db/migration";
import { createClassBridgeAuth, handleClassBridgeAuthRequest } from "./auth.mjs";
import { resolveAuthenticatedSchoolContext } from "./auth-context.mjs";
import { acceptSchoolInvitation } from "./invitation-acceptance.mjs";
import { hashInvitationSecret } from "./invitation-security.mjs";
import { createSchoolForVerifiedUser } from "./school-onboarding.mjs";
import { handleSchoolApiRequest } from "./school-api.mjs";
import { handleStudentApiRequest } from "./student-api.mjs";

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

function authorized(request, env) {
  return request.headers.get("x-classbridge-test-control") === env.TEST_CONTROL_TOKEN;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const captureEmail = (kind) => async ({ user, url, token }) => {
      await env.DB.prepare(
        "INSERT INTO __test_email_outbox (kind, email, url, token, createdAt) VALUES (?, ?, ?, ?, ?)"
      ).bind(kind, user.email, url, token, new Date().toISOString()).run();
    };
    const authOptions = {
      emailAndPasswordEnabled: true,
      sendVerificationEmail: captureEmail("verification"),
      sendResetPassword: captureEmail("reset"),
      sendVerificationOnSignUp: true,
      emailVerificationExpiresIn: 120,
      resetPasswordTokenExpiresIn: 10
    };
    const auth = createClassBridgeAuth(env, authOptions);

    // This Worker is used only by the local integration test. These control
    // endpoints are not present in worker.js or the production Wrangler config.
    if (url.pathname === "/__test/migrate") {
      if (request.method !== "POST" || !authorized(request, env)) return json({ error: "not_found" }, 404);
      try {
        const { toBeCreated, toBeAdded, runMigrations } = await getMigrations(auth.options);
        await runMigrations();
        await env.DB.prepare("CREATE TABLE IF NOT EXISTS __test_email_outbox (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, email TEXT NOT NULL, url TEXT NOT NULL, token TEXT NOT NULL, createdAt TEXT NOT NULL)").run();
        await env.DB.prepare("CREATE TABLE IF NOT EXISTS __test_batch_probe (id INTEGER PRIMARY KEY AUTOINCREMENT, value TEXT NOT NULL)").run();
        return json({
          status: "migrated",
          createdTables: toBeCreated.map((item) => item.table),
          alteredTables: toBeAdded.map((item) => item.table)
        });
      } catch (error) {
        return json({ error: "migration_failed", message: error instanceof Error ? error.message : "unknown" }, 500);
      }
    }

    if (url.pathname === "/__test/school-api" || url.pathname.startsWith("/__test/school-api/")) {
      if (!authorized(request, env)) return json({ error: "not_found" }, 404);
      const apiPath = "/api/schools" + url.pathname.slice("/__test/school-api".length);
      const apiRequest = new Request(new URL(apiPath + url.search, request.url), request);
      const response = await handleSchoolApiRequest({ request: apiRequest, env, auth });
      return response || json({ error: "not_found" }, 404);
    }

    if (url.pathname === "/__test/student-api" || url.pathname.startsWith("/__test/student-api/")) {
      if (!authorized(request, env)) return json({ error: "not_found" }, 404);
      const apiPath = "/api" + (url.pathname.slice("/__test/student-api".length) || "/");
      const apiRequest = new Request(new URL(apiPath + url.search, request.url), request);
      const response = await handleStudentApiRequest({ request: apiRequest, env, auth });
      return response || json({ error: "not_found" }, 404);
    }

    if (url.pathname === "/__test/student-api-audit") {
      if (request.method !== "GET" || !authorized(request, env)) return json({ error: "not_found" }, 404);
      const schoolId = url.searchParams.get("schoolId");
      if (!schoolId || schoolId.length > 128) return json({ error: "invalid_school_id" }, 400);
      const rows = await env.DB.prepare(
        "SELECT action, metadata_json FROM audit_logs WHERE school_id = ? AND entity_type = 'student' ORDER BY created_at DESC LIMIT 20"
      ).bind(schoolId).all();
      return json({ count: rows.results.length, events: rows.results });
    }

    if (url.pathname === "/__test/school-api-audit") {
      if (request.method !== "GET" || !authorized(request, env)) return json({ error: "not_found" }, 404);
      const schoolId = url.searchParams.get("schoolId");
      if (!schoolId || schoolId.length > 128) return json({ error: "invalid_school_id" }, 400);
      const rows = await env.DB.prepare(
        "SELECT action, metadata_json, COUNT(*) OVER () AS audit_count FROM audit_logs WHERE school_id = ? AND action = 'school.updated' ORDER BY created_at DESC LIMIT 10"
      ).bind(schoolId).all();
      return json({ audit_count: rows.results.length, events: rows.results });
    }

    if (url.pathname === "/__test/create-school") {
      if (request.method !== "POST" || !authorized(request, env)) return json({ error: "not_found" }, 404);
      const session = await auth.api.getSession({ headers: request.headers });
      if (!session?.user || !session?.session) return json({ ok: false, status: 401, error: "unauthorized" }, 401);
      const body = await request.json().catch(() => null);
      const result = await createSchoolForVerifiedUser({
        db: env.DB,
        sessionUser: session.user,
        input: body,
        requestId: request.headers.get("cf-ray")
      });
      return json(result, result.status);
    }

    if (url.pathname === "/__test/school-onboarding-state") {
      if (request.method !== "GET" || !authorized(request, env)) return json({ error: "not_found" }, 404);
      const slug = url.searchParams.get("slug");
      if (!slug || slug.length > 64) return json({ error: "invalid_slug" }, 400);
      const state = await env.DB.prepare(
        "SELECT COUNT(*) AS school_count, (SELECT COUNT(*) FROM school_memberships sm JOIN schools s ON s.id = sm.school_id WHERE s.slug = ? AND sm.role = 'school_admin' AND sm.status = 'active') AS admin_count, (SELECT COUNT(*) FROM audit_logs al JOIN schools s ON s.id = al.school_id WHERE s.slug = ? AND al.action = 'school.created') AS audit_count FROM schools WHERE slug = ?"
      ).bind(slug, slug, slug).first();
      return json(state || { school_count: 0, admin_count: 0, audit_count: 0 });
    }

    if (url.pathname === "/__test/school-onboarding-audit-fault") {
      if (request.method !== "POST" || !authorized(request, env)) return json({ error: "not_found" }, 404);
      const body = await request.json().catch(() => ({}));
      if (!["install", "remove"].includes(body.action)) return json({ error: "invalid_action" }, 400);
      if (body.action === "install") {
        await env.DB.prepare(
          "CREATE TRIGGER IF NOT EXISTS __test_fail_school_onboarding_audit BEFORE INSERT ON audit_logs WHEN NEW.action = 'school.created' BEGIN SELECT RAISE(ABORT, 'injected school onboarding audit failure'); END"
        ).run();
      } else {
        await env.DB.prepare("DROP TRIGGER IF EXISTS __test_fail_school_onboarding_audit").run();
      }
      return json({ status: body.action + "ed" });
    }

    if (url.pathname === "/__test/seed-school-context") {
      if (request.method !== "POST" || !authorized(request, env)) return json({ error: "not_found" }, 404);
      const body = await request.json().catch(() => ({}));
      const required = ["authUserId", "profileId", "schoolId", "membershipId", "schoolName", "schoolSlug", "email", "role", "membershipStatus", "schoolStatus"];
      if (required.some((key) => typeof body[key] !== "string" || !body[key].trim())) {
        return json({ error: "invalid_school_context_seed" }, 400);
      }
      const now = new Date().toISOString();
      try {
        const statements = [
          env.DB.prepare("INSERT INTO schools (id, name, slug, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
            .bind(body.schoolId, body.schoolName, body.schoolSlug, body.schoolStatus, now, now)
        ];
        const existingProfile = await env.DB.prepare("SELECT id FROM profiles WHERE id = ?").bind(body.profileId).first();
        if (!existingProfile) {
          statements.push(
            env.DB.prepare("INSERT INTO profiles (id, display_name, email, created_at, updated_at) VALUES (?, ?, ?, ?, ?)")
              .bind(body.profileId, "Integration Test Profile", body.email, now, now)
          );
        }
        statements.push(
          env.DB.prepare("INSERT INTO school_memberships (id, school_id, profile_id, role, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
            .bind(body.membershipId, body.schoolId, body.profileId, body.role, body.membershipStatus, now, now)
        );
        const existingLink = await env.DB.prepare("SELECT id FROM auth_identity_links WHERE auth_user_id = ?").bind(body.authUserId).first();
        if (!existingLink) {
          statements.push(
            env.DB.prepare("INSERT INTO auth_identity_links (id, auth_user_id, profile_id, created_at) VALUES (?, ?, ?, ?)")
              .bind("link-" + body.authUserId, body.authUserId, body.profileId, now)
          );
        }
        await env.DB.batch(statements);
        return json({ status: "seeded" });
      } catch (error) {
        return json({ error: "school_context_seed_failed", message: error instanceof Error ? error.message : "unknown" }, 500);
      }
    }

    if (url.pathname === "/__test/seed-invitation") {
      if (request.method !== "POST" || !authorized(request, env)) return json({ error: "not_found" }, 404);
      const body = await request.json().catch(() => ({}));
      const required = ["schoolId", "schoolSlug", "inviteeProfileId", "adminProfileId", "inviteeEmail", "token"];
      if (required.some((key) => typeof body[key] !== "string" || !body[key].trim())) {
        return json({ error: "invalid_invitation_seed" }, 400);
      }
      try {
        const now = new Date().toISOString();
        const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
        const tokenHash = await hashInvitationSecret(body.token);
        await env.DB.batch([
          env.DB.prepare("INSERT INTO schools (id, name, slug, status, created_at, updated_at) VALUES (?, ?, ?, 'active', ?, ?)")
            .bind(body.schoolId, "Invitation Integration School", body.schoolSlug, now, now),
          env.DB.prepare("INSERT INTO profiles (id, display_name, email, created_at, updated_at) VALUES (?, ?, ?, ?, ?)")
            .bind(body.adminProfileId, "Invitation Admin", "admin-" + body.schoolSlug + "@example.invalid", now, now),
          env.DB.prepare("INSERT INTO profiles (id, display_name, email, created_at, updated_at) VALUES (?, ?, ?, ?, ?)")
            .bind(body.inviteeProfileId, "Invitation Invitee", body.inviteeEmail, now, now),
          env.DB.prepare("INSERT INTO school_memberships (id, school_id, profile_id, role, status, created_at, updated_at) VALUES (?, ?, ?, 'school_admin', 'active', ?, ?)")
            .bind("admin-" + body.schoolId, body.schoolId, body.adminProfileId, now, now),
          env.DB.prepare("INSERT INTO school_memberships (id, school_id, profile_id, role, status, created_at, updated_at) VALUES (?, ?, ?, 'teacher', 'invited', ?, ?)")
            .bind("invitee-" + body.schoolId, body.schoolId, body.inviteeProfileId, now, now),
          env.DB.prepare("INSERT INTO school_invitations (id, school_id, membership_id, invited_email, token_hash, status, created_by_membership_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?)")
            .bind("invitation-" + body.schoolId, body.schoolId, "invitee-" + body.schoolId, body.inviteeEmail.toLowerCase(), tokenHash, "admin-" + body.schoolId, now, expiresAt)
        ]);
        return json({ status: "seeded", invitationId: "invitation-" + body.schoolId });
      } catch (error) {
        return json({ error: "invitation_seed_failed", message: error instanceof Error ? error.message : "unknown" }, 500);
      }
    }

    if (url.pathname === "/__test/invitation-audit-fault") {
      if (request.method !== "POST" || !authorized(request, env)) return json({ error: "not_found" }, 404);
      const body = await request.json().catch(() => ({}));
      if (!["install", "remove"].includes(body.action)) return json({ error: "invalid_action" }, 400);
      if (body.action === "install") {
        await env.DB.prepare(
          "CREATE TRIGGER IF NOT EXISTS __test_fail_invitation_audit BEFORE INSERT ON audit_logs WHEN NEW.action = 'membership.invitation_accepted' BEGIN SELECT RAISE(ABORT, 'injected invitation audit failure'); END"
        ).run();
      } else {
        await env.DB.prepare("DROP TRIGGER IF EXISTS __test_fail_invitation_audit").run();
      }
      return json({ status: body.action + "ed" });
    }

    if (url.pathname === "/__test/accept-invitation") {
      if (request.method !== "POST" || !authorized(request, env)) return json({ error: "not_found" }, 404);
      const body = await request.json().catch(() => ({}));
      const session = await auth.api.getSession({ headers: request.headers });
      if (!session?.user || !session?.session) return json({ ok: false, error: "unauthorized" }, 401);
      const result = await acceptSchoolInvitation({
        db: env.DB,
        sessionUser: session.user,
        token: body.token
      });
      return json(result, result.status);
    }

    if (url.pathname === "/__test/invitation-state") {
      if (request.method !== "GET" || !authorized(request, env)) return json({ error: "not_found" }, 404);
      const invitationId = url.searchParams.get("invitationId");
      if (!invitationId || invitationId.length > 128) return json({ error: "invalid_invitation_id" }, 400);
      const state = await env.DB.prepare(
        "SELECT i.status AS invitation_status, sm.status AS membership_status, ail.auth_user_id, ail.profile_id, (SELECT COUNT(*) FROM audit_logs al WHERE al.entity_id = i.id AND al.action = 'membership.invitation_accepted') AS audit_count, (SELECT COUNT(*) FROM invitation_acceptance_claims c WHERE c.invitation_id = i.id) AS claim_count FROM school_invitations i JOIN school_memberships sm ON sm.id = i.membership_id AND sm.school_id = i.school_id LEFT JOIN auth_identity_links ail ON ail.profile_id = sm.profile_id WHERE i.id = ?"
      ).bind(invitationId).first();
      return state ? json(state) : json({ error: "not_found" }, 404);
    }

    if (url.pathname === "/__test/school-context") {
      if (request.method !== "GET" || !authorized(request, env)) return json({ error: "not_found" }, 404);
      const result = await resolveAuthenticatedSchoolContext({
        auth,
        request,
        db: env.DB,
        selectedSchoolId: url.searchParams.get("schoolId")
      });
      return json(result, result.status || 200);
    }

    if (url.pathname === "/__test/schema") {
      if (request.method !== "GET" || !authorized(request, env)) return json({ error: "not_found" }, 404);
      try {
        const tableNames = ["user", "session", "account", "verification", "rateLimit"];
        const tables = {};
        for (const table of tableNames) {
          const columns = await env.DB.prepare('PRAGMA table_info("' + table + '")').all();
          const indexes = await env.DB.prepare('PRAGMA index_list("' + table + '")').all();
          const indexDetails = [];
          for (const index of indexes.results || []) {
            const details = await env.DB.prepare('PRAGMA index_info("' + index.name + '")').all();
            indexDetails.push({
              name: index.name,
              unique: Boolean(index.unique),
              columns: (details.results || []).map((column) => column.name)
            });
          }
          const definition = await env.DB.prepare(
            "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?"
          ).bind(table).first();
          tables[table] = {
            columns: (columns.results || []).map((column) => ({
              name: column.name,
              type: column.type,
              notnull: Boolean(column.notnull),
              pk: Number(column.pk)
            })),
            indexes: indexDetails,
            sql: definition?.sql || null
          };
        }
        return json({ tables });
      } catch (error) {
        return json({ error: "schema_inspection_failed", message: error instanceof Error ? error.message : "unknown" }, 500);
      }
    }

    if (url.pathname === "/__test/batch-rollback") {
      if (request.method !== "POST" || !authorized(request, env)) return json({ error: "not_found" }, 404);
      await env.DB.prepare("DELETE FROM __test_batch_probe").run();
      let failed = false;
      try {
        await env.DB.batch([
          env.DB.prepare("INSERT INTO __test_batch_probe (value) VALUES (?)").bind("must-roll-back"),
          env.DB.prepare("INSERT INTO __classbridge_forced_batch_failure__ (value) VALUES (?)").bind("force-error")
        ]);
      } catch {
        failed = true;
      }
      const result = await env.DB.prepare("SELECT COUNT(*) AS count FROM __test_batch_probe").first();
      return json({ failed, committedCount: Number(result?.count || 0) });
    }

    if (url.pathname === "/__test/fault-trigger") {
      if (request.method !== "POST" || !authorized(request, env)) return json({ error: "not_found" }, 404);
      const body = await request.json().catch(() => ({}));
      const table = body.table;
      const action = body.action;
      if (!["account", "session"].includes(table) || !["install", "remove"].includes(action)) {
        return json({ error: "invalid_fault_request" }, 400);
      }
      const trigger = "__test_fail_" + table + "_insert";
      if (action === "install") {
        await env.DB.prepare(
          "CREATE TRIGGER IF NOT EXISTS " + trigger + " BEFORE INSERT ON " + table +
          " BEGIN SELECT RAISE(ABORT, 'injected " + table + " insert failure'); END"
        ).run();
      } else {
        await env.DB.prepare("DROP TRIGGER IF EXISTS " + trigger).run();
      }
      return json({ status: action + "ed", table });
    }

    if (url.pathname === "/__test/auth-state") {
      if (request.method !== "GET" || !authorized(request, env)) return json({ error: "not_found" }, 404);
      const email = url.searchParams.get("email");
      if (!email || email.length > 254) return json({ error: "invalid_email" }, 400);
      const user = await env.DB.prepare("SELECT id FROM user WHERE email = ?").bind(email).first();
      const account = user ? await env.DB.prepare("SELECT COUNT(*) AS count FROM account WHERE userId = ?").bind(user.id).first() : { count: 0 };
      const session = user ? await env.DB.prepare("SELECT COUNT(*) AS count FROM session WHERE userId = ?").bind(user.id).first() : { count: 0 };
      return json({
        userCount: user ? 1 : 0,
        accountCount: Number(account?.count || 0),
        sessionCount: Number(session?.count || 0)
      });
    }

    if (url.pathname === "/__test/expire-session") {
      if (request.method !== "POST" || !authorized(request, env)) return json({ error: "not_found" }, 404);
      const body = await request.json().catch(() => ({}));
      if (typeof body.sessionId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(body.sessionId)) {
        return json({ error: "invalid_session_id" }, 400);
      }
      await env.DB.prepare("UPDATE session SET expiresAt = ? WHERE id = ?")
        .bind(new Date(0).toISOString(), body.sessionId)
        .run();
      return json({ status: "expired" });
    }

    if (url.pathname === "/__test/emails") {
      if (request.method !== "GET" || !authorized(request, env)) return json({ error: "not_found" }, 404);
      const kind = url.searchParams.get("kind");
      const email = url.searchParams.get("email");
      if (!["verification", "reset"].includes(kind) || !email || email.length > 254) {
        return json({ error: "invalid_query" }, 400);
      }
      const captured = await env.DB.prepare(
        "SELECT kind, email, url, token, createdAt FROM __test_email_outbox WHERE kind = ? AND email = ? ORDER BY id DESC LIMIT 1"
      ).bind(kind, email).first();
      return captured ? json(captured) : json({ error: "not_found" }, 404);
    }

    if (url.pathname.startsWith("/api/auth/")) {
      let requestAuthOptions = authOptions;
      if (url.pathname === "/api/auth/sign-up/email") {
        const signupBody = await request.clone().json().catch(() => ({}));
        if (typeof signupBody.email === "string" && signupBody.email.startsWith("expired-verification-")) {
          requestAuthOptions = { ...authOptions, emailVerificationExpiresIn: 1 };
        }
      }
      return handleClassBridgeAuthRequest(env, request, requestAuthOptions);
    }
    if (url.pathname === "/__test/health") return json({ status: "ok" });
    return json({ error: "not_found" }, 404);
  }
};
