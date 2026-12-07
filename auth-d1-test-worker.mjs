import { getMigrations } from "better-auth/db/migration";
import { createClassBridgeAuth } from "./auth.mjs";

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

function authorized(request, env) {
  return request.headers.get("x-classbridge-test-control") === env.TEST_CONTROL_TOKEN;
}

function databaseForRequest(env, request) {
  const failureLabel = request.headers.get("x-classbridge-test-fail-batch");
  let injected = false;
  return new Proxy(env.DB, {
    get(target, property) {
      if (property === "batch") {
        return async (statements) => {
          if (!failureLabel || injected) return target.batch(statements);
          injected = true;
          try {
            // The invalid final statement forces the real D1 batch to roll
            // back all preceding statements in that same batch.
            return await target.batch([
              ...statements,
              target.prepare("INSERT INTO __classbridge_forced_batch_failure__ (value) VALUES ('fail')")
            ]);
          } catch (error) {
            await env.DB.prepare(
              "INSERT INTO __test_fault_log (operation, createdAt) VALUES (?, ?)"
            ).bind(failureLabel, new Date().toISOString()).run();
            throw error;
          }
        };
      }
      const value = Reflect.get(target, property, target);
      // Preserve constructor identity so Better Auth still detects the native D1 binding.
      if (property === "constructor") return value;
      return typeof value === "function" ? value.bind(target) : value;
    }
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const captureEmail = (kind) => async ({ user, url, token }) => {
      await env.DB.prepare(
        "INSERT INTO __test_email_outbox (kind, email, url, token, createdAt) VALUES (?, ?, ?, ?, ?)"
      ).bind(kind, user.email, url, token, new Date().toISOString()).run();
    };
    const authEnv = { ...env, DB: databaseForRequest(env, request) };
    const auth = createClassBridgeAuth(authEnv, {
      emailAndPasswordEnabled: true,
      sendVerificationEmail: captureEmail("verification"),
      sendResetPassword: captureEmail("reset"),
      sendVerificationOnSignUp: true,
      emailVerificationExpiresIn: 2,
      resetPasswordTokenExpiresIn: 10
    });

    // This Worker is used only by the local integration test. These control
    // endpoints are not present in worker.js or the production Wrangler config.
    if (url.pathname === "/__test/migrate") {
      if (request.method !== "POST" || !authorized(request, env)) return json({ error: "not_found" }, 404);
      try {
        const { toBeCreated, toBeAdded, runMigrations } = await getMigrations(auth.options);
        await runMigrations();
        await env.DB.prepare("CREATE TABLE IF NOT EXISTS __test_email_outbox (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, email TEXT NOT NULL, url TEXT NOT NULL, token TEXT NOT NULL, createdAt TEXT NOT NULL)").run();
        await env.DB.prepare("CREATE TABLE IF NOT EXISTS __test_fault_log (id INTEGER PRIMARY KEY AUTOINCREMENT, operation TEXT NOT NULL, createdAt TEXT NOT NULL)").run();
        return json({
          status: "migrated",
          createdTables: toBeCreated.map((item) => item.table),
          alteredTables: toBeAdded.map((item) => item.table)
        });
      } catch (error) {
        return json({ error: "migration_failed", message: error instanceof Error ? error.message : "unknown" }, 500);
      }
    }

    if (url.pathname === "/__test/schema") {
      if (request.method !== "GET" || !authorized(request, env)) return json({ error: "not_found" }, 404);
      try {
        const tableNames = ["user", "session", "account", "verification"];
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

    if (url.pathname === "/__test/state") {
      if (request.method !== "GET" || !authorized(request, env)) return json({ error: "not_found" }, 404);
      const email = url.searchParams.get("email");
      if (!email || email.length > 254) return json({ error: "invalid_query" }, 400);
      const user = await env.DB.prepare("SELECT id FROM user WHERE email = ?").bind(email).first();
      if (!user) return json({ userCount: 0, accountCount: 0, sessionCount: 0 });
      const [accounts, sessions] = await Promise.all([
        env.DB.prepare("SELECT COUNT(*) AS count FROM account WHERE userId = ?").bind(user.id).first(),
        env.DB.prepare("SELECT COUNT(*) AS count FROM session WHERE userId = ?").bind(user.id).first()
      ]);
      return json({
        userCount: 1,
        accountCount: Number(accounts?.count || 0),
        sessionCount: Number(sessions?.count || 0)
      });
    }

    if (url.pathname === "/__test/faults") {
      if (request.method !== "GET" || !authorized(request, env)) return json({ error: "not_found" }, 404);
      const operation = url.searchParams.get("operation");
      if (!operation || operation.length > 40) return json({ error: "invalid_query" }, 400);
      const result = await env.DB.prepare("SELECT COUNT(*) AS count FROM __test_fault_log WHERE operation = ?")
        .bind(operation).first();
      return json({ count: Number(result?.count || 0) });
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

    if (url.pathname.startsWith("/api/auth/")) return auth.handler(request);
    if (url.pathname === "/__test/health") return json({ status: "ok" });
    return json({ error: "not_found" }, 404);
  }
};
