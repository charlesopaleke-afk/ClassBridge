import { betterAuth } from "better-auth";
import { createAuthMiddleware } from "better-auth/api";

function requireHttpsOrigin(value, label) {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`Missing ${label}.`);
  }

  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${label} must be a valid HTTPS origin.`);
  }

  if (
    parsed.protocol !== "https:" ||
    parsed.username ||
    parsed.password ||
    parsed.pathname !== "/" ||
    parsed.search ||
    parsed.hash
  ) {
    throw new Error(`${label} must be an HTTPS origin without a path or credentials.`);
  }

  return parsed.origin;
}

function parseTrustedOrigins(value, baseOrigin) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error("BETTER_AUTH_TRUSTED_ORIGINS must contain an explicit origin allowlist.");
  }

  const origins = [...new Set(value.split(",").map((item) => item.trim()).filter(Boolean))]
    .map((item) => requireHttpsOrigin(item, "Each trusted origin"));

  if (!origins.includes(baseOrigin)) {
    throw new Error("BETTER_AUTH_TRUSTED_ORIGINS must include BETTER_AUTH_URL.");
  }

  return origins;
}

/**
 * Construct a Better Auth instance for one Worker request environment.
 *
 * Password authentication is disabled by default. The explicit opt-in is
 * used only by the isolated D1 integration Worker until email delivery,
 * abuse controls and production auth routes have been reviewed.
 */
export function createClassBridgeAuth(env, {
  emailAndPasswordEnabled = false,
  requireEmailVerification = false,
  sendVerificationEmail,
  sendResetPassword,
  sendVerificationOnSignUp = false,
  emailVerificationExpiresIn = 60 * 60,
  resetPasswordTokenExpiresIn = 60 * 60
} = {}) {
  if (
    !env?.DB ||
    typeof env.DB.prepare !== "function" ||
    typeof env.DB.batch !== "function"
  ) {
    throw new Error("A valid Cloudflare D1 binding is required.");
  }

  const secret = env.BETTER_AUTH_SECRET;
  if (typeof secret !== "string" || new TextEncoder().encode(secret).length < 32) {
    throw new Error("BETTER_AUTH_SECRET must contain at least 32 bytes.");
  }

  for (const [label, callback] of [
    ["sendVerificationEmail", sendVerificationEmail],
    ["sendResetPassword", sendResetPassword]
  ]) {
    if (callback !== undefined && typeof callback !== "function") {
      throw new Error(`${label} must be a function when provided.`);
    }
  }
  for (const [label, seconds] of [
    ["emailVerificationExpiresIn", emailVerificationExpiresIn],
    ["resetPasswordTokenExpiresIn", resetPasswordTokenExpiresIn]
  ]) {
    if (!Number.isInteger(seconds) || seconds < 1) {
      throw new Error(`${label} must be a positive integer number of seconds.`);
    }
  }

  const baseOrigin = requireHttpsOrigin(env.BETTER_AUTH_URL, "BETTER_AUTH_URL");
  const trustedOrigins = parseTrustedOrigins(
    env.BETTER_AUTH_TRUSTED_ORIGINS,
    baseOrigin
  );

  // The D1 adapter executes some Better Auth registration writes sequentially.
  // Track only a user created by this request so a later failed signup can
  // compensate that exact identity without touching pre-existing accounts.
  let userCreatedByThisRequest = null;

  return betterAuth({
    appName: "ClassBridge",
    database: env.DB,
    secret,
    baseURL: baseOrigin,
    trustedOrigins,
    emailAndPassword: {
      enabled: emailAndPasswordEnabled,
      requireEmailVerification,
      resetPasswordTokenExpiresIn,
      ...(sendResetPassword ? { sendResetPassword } : {})
    },
    databaseHooks: {
      user: {
        create: {
          after: async (user) => {
            userCreatedByThisRequest = user.id;
          }
        }
      }
    },
    hooks: {
      after: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== "/sign-up/email" || !userCreatedByThisRequest) return;
        const returned = ctx.context.returned;
        const failed = returned instanceof Error ||
          (returned instanceof Response && !returned.ok);
        if (!failed) return;

        try {
          // Deleting the newly-created user also removes any partial account or
          // session rows through the Better Auth schema's cascading foreign keys.
          await env.DB.prepare("DELETE FROM user WHERE id = ?")
            .bind(userCreatedByThisRequest)
            .run();
        } catch {
          // Preserve the original signup error; never log identity or credentials.
          console.error("ClassBridge failed to compensate an incomplete signup.");
        }
      })
    },
    ...(sendVerificationEmail ? {
      emailVerification: {
        sendVerificationEmail,
        sendOnSignUp: sendVerificationOnSignUp,
        expiresIn: emailVerificationExpiresIn
      }
    } : {}),
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24
    },
    advanced: {
      ipAddress: {
        ipAddressHeaders: ["cf-connecting-ip"]
      },
      useSecureCookies: true,
      defaultCookieAttributes: {
        httpOnly: true,
        secure: true,
        sameSite: "lax"
      }
    }
  });
}
