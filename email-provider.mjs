const RESEND_ENDPOINT = "https://api.resend.com/emails";

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

function requiredString(value, label) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`ClassBridge email configuration is missing ${label}.`);
  }
  return value.trim();
}

function safeActionUrl(value, label) {
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`ClassBridge ${label} URL must be valid HTTPS.`);
  }
  if (parsed.protocol !== "https:") {
    throw new Error(`ClassBridge ${label} URL must be valid HTTPS.`);
  }
  return parsed.toString();
}

/**
 * Resend adapter for Cloudflare Workers.
 * No API key or sender address is read until an email is actually sent.
 * Tests can inject fetchImpl; production uses the Worker fetch runtime.
 */
export function createClassBridgeEmailProvider(env, {
  fetchImpl = fetch
} = {}) {
  if (typeof fetchImpl !== "function") {
    throw new Error("A Fetch-compatible implementation is required.");
  }

  async function send({ to, subject, html, text }) {
    const apiKey = requiredString(env?.RESEND_API_KEY, "RESEND_API_KEY");
    const from = requiredString(env?.RESEND_FROM_EMAIL, "RESEND_FROM_EMAIL");
    const recipient = requiredString(to, "recipient email");
    if (!subject || !html || !text) {
      throw new Error("ClassBridge transactional emails require subject, HTML and text content.");
    }

    let response;
    try {
      response = await fetchImpl(RESEND_ENDPOINT, {
        method: "POST",
        headers: {
          authorization: `Bearer ${apiKey}`,
          "content-type": "application/json"
        },
        body: JSON.stringify({ from, to: [recipient], subject, html, text })
      });
    } catch {
      throw new Error("ClassBridge email provider request failed before a response was received.");
    }

    if (!response.ok) {
      throw new Error(`ClassBridge email provider rejected the request (HTTP ${response.status}).`);
    }

    const result = await response.json().catch(() => ({}));
    if (typeof result.id !== "string" || result.id.length === 0) {
      throw new Error("ClassBridge email provider returned an invalid success response.");
    }
    return { id: result.id };
  }

  return {
    sendVerificationEmail: async ({ user, url }) => {
      const link = safeActionUrl(url, "verification");
      const name = escapeHtml(user?.name || "there");
      return send({
        to: user?.email,
        subject: "Verify your ClassBridge email",
        html: `<p>Hello ${name},</p><p>Verify your email address to continue setting up your ClassBridge account.</p><p><a href="${escapeHtml(link)}">Verify email address</a></p><p>If you did not create this account, you can ignore this message.</p>`,
        text: `Hello ${user?.name || "there"},\n\nVerify your email address to continue setting up your ClassBridge account:\n${link}\n\nIf you did not create this account, you can ignore this message.`
      });
    },

    sendResetPassword: async ({ user, url }) => {
      const link = safeActionUrl(url, "password reset");
      const name = escapeHtml(user?.name || "there");
      return send({
        to: user?.email,
        subject: "Reset your ClassBridge password",
        html: `<p>Hello ${name},</p><p>We received a request to reset your ClassBridge password.</p><p><a href="${escapeHtml(link)}">Reset password</a></p><p>If you did not request this, you can ignore this message.</p>`,
        text: `Hello ${user?.name || "there"},\n\nReset your ClassBridge password using this link:\n${link}\n\nIf you did not request this, you can ignore this message.`
      });
    },

    sendSchoolInvitation: async ({ to, schoolName, role, invitationUrl }) => {
      const link = safeActionUrl(invitationUrl, "invitation");
      const school = requiredString(schoolName, "school name");
      const accessRole = requiredString(role, "invitation role");
      return send({
        to,
        subject: `Invitation to join ${school} on ClassBridge`,
        html: `<p>You have been invited to join <strong>${escapeHtml(school)}</strong> on ClassBridge as <strong>${escapeHtml(accessRole)}</strong>.</p><p><a href="${escapeHtml(link)}">Review invitation</a></p><p>If you were not expecting this invitation, you can ignore this message.</p>`,
        text: `You have been invited to join ${school} on ClassBridge as ${accessRole}.\n\nReview invitation:\n${link}\n\nIf you were not expecting this invitation, you can ignore this message.`
      });
    }
  };
}
