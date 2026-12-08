#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const ROOT = process.cwd();
const SKIP_DIRS = new Set([".git", "node_modules", ".wrangler", ".wrangler-build", ".cache", "coverage"]);
const SKIP_EXTENSIONS = new Set([
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".pdf", ".zip",
  ".gz", ".sqlite", ".sqlite3", ".db", ".woff", ".woff2", ".ttf", ".otf",
  ".mp4", ".mov", ".xlsx", ".xls"
]);

const RULES = [
  { name: "AWS access key", regex: /\bAKIA[0-9A-Z]{16}\b/g },
  { name: "GitHub access token", regex: /\b(?:gh[pousr]_[A-Za-z0-9_]{30,}|github_pat_[A-Za-z0-9_]{50,})\b/g },
  { name: "Google API key", regex: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { name: "Stripe secret key", regex: /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g },
  { name: "OpenAI API key", regex: /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,}\b/g },
  { name: "Anthropic API key", regex: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/g },
  { name: "npm access token", regex: /\bnpm_[A-Za-z0-9]{30,}\b/g },
  { name: "Slack access token", regex: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g },
  { name: "Bearer token", regex: /\bBearer\s+[A-Za-z0-9._~+/-]{24,}={0,2}/gi },
  { name: "Private key material", regex: new RegExp("-----BEGIN " + "(?:RSA |DSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----", "g") },
  {
    name: "Possible hard-coded credential assignment",
    regex: /\b(?:api[_-]?key|service[_-]?role(?:[_-]?key)?|private[_-]?key|client[_-]?secret|access[_-]?token|auth[_-]?token|password|secret|bearer)\b\s*[:=]\s*["'`]([^"'`\s]{16,})["'`]/gi
  }
];

function isPlaceholder(value) {
  return /^(?:your[_-]|replace[_-]|change[_-]?me|placeholder|example|process\.env|env\.|\$\{|<|\*{3,})/i.test(value);
}

function scanText(text, file) {
  const findings = [];
  for (const rule of RULES) {
    rule.regex.lastIndex = 0;
    let match;
    while ((match = rule.regex.exec(text)) !== null) {
      const captured = match[1] ?? match[0];
      if (rule.name === "Possible hard-coded credential assignment" && isPlaceholder(captured)) continue;
      const line = text.slice(0, match.index).split("\n").length;
      findings.push({ file, line, rule: rule.name });
      if (rule.regex.lastIndex === match.index) rule.regex.lastIndex++;
    }
  }
  return findings;
}

function walk(target, findings) {
  let stat;
  try { stat = fs.statSync(target); } catch { return; }
  if (stat.isDirectory()) {
    if (SKIP_DIRS.has(path.basename(target))) return;
    for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
      walk(path.join(target, entry.name), findings);
    }
    return;
  }
  if (!stat.isFile() || SKIP_EXTENSIONS.has(path.extname(target).toLowerCase())) return;
  let content;
  try { content = fs.readFileSync(target, "utf8"); } catch { return; }
  if (content.includes("\u0000")) return;
  findings.push(...scanText(content, path.relative(ROOT, target) || path.basename(target)));
}

function selfTest() {
  const cases = [
    { label: "AWS key", text: "AKIA" + "A".repeat(16), expected: true },
    { label: "GitHub token", text: "ghp_" + "a".repeat(36), expected: true },
    { label: "Google key", text: "AIza" + "a".repeat(35), expected: true },
    { label: "Stripe key", text: "sk_live_" + "a".repeat(24), expected: true },
    { label: "OpenAI key", text: "sk-proj-" + "a".repeat(32), expected: true },
    { label: "Anthropic key", text: "sk-ant-" + "a".repeat(32), expected: true },
    { label: "service-role assignment", text: "SERVICE_ROLE_KEY = " + String.fromCharCode(34) + "a_secret_value_longer_than_16" + String.fromCharCode(34), expected: true },
    { label: "bearer token", text: "Bearer " + "a".repeat(30), expected: true },
    { label: "private key header", text: "-----BEGIN " + "PRIVATE KEY-----", expected: true },
    { label: "runtime environment reference", text: 'const apiKey = process.env.API_KEY;', expected: false },
    { label: "documented placeholder", text: 'const secret = "replace_me_with_a_real_secret";', expected: false }
  ];
  let failed = false;
  for (const item of cases) {
    const found = scanText(item.text, "<self-test>").length > 0;
    const passed = found === item.expected;
    process.stdout.write(`${passed ? "PASS" : "FAIL"} ${item.label}\n`);
    if (!passed) failed = true;
  }
  process.exitCode = failed ? 1 : 0;
}

if (process.argv.includes("--self-test")) {
  selfTest();
} else {
  const targets = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
  const findings = [];
  let missingTarget = false;
  for (const target of (targets.length ? targets : [ROOT])) {
    const absolute = path.resolve(ROOT, target);
    if (!fs.existsSync(absolute)) {
      process.stderr.write(`Security scan target does not exist: ${target}\n`);
      missingTarget = true;
      continue;
    }
    walk(absolute, findings);
  }
  if (missingTarget) {
    process.exitCode = 2;
  } else if (findings.length) {
    for (const finding of findings) {
      process.stderr.write(`POTENTIAL SECRET: ${finding.file}:${finding.line} — ${finding.rule}\n`);
    }
    process.stderr.write(`\nSecurity scan failed: ${findings.length} potential secret(s) detected. Values were not printed.\n`);
    process.exitCode = 1;
  } else {
    process.stdout.write("Security scan passed: no matching credential patterns found.\n");
  }
}
