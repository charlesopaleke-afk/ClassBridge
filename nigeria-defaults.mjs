// Nigerian school-system defaults shared by the frontend and (later) the API.
// Everything here is a *starting preset*: schools can edit levels, grading and
// assessment splits, because practice differs between states and between
// private and public schools.

export const TERMS = Object.freeze(["First term", "Second term", "Third term"]);

// Nursery (KG/Pre-school), Primary 1-6, Junior Secondary 1-3, Senior Secondary 1-3.
export const LEVELS = Object.freeze({
  Nursery: Object.freeze(["Nursery 1", "Nursery 2", "Nursery 3"]),
  Primary: Object.freeze(["Primary 1", "Primary 2", "Primary 3", "Primary 4", "Primary 5", "Primary 6"]),
  JSS: Object.freeze(["JSS 1", "JSS 2", "JSS 3"]),
  SSS: Object.freeze(["SSS 1", "SSS 2", "SSS 3"])
});

export const CLASS_NAMES = Object.freeze(Object.values(LEVELS).flat());

// Grade scheme used by many primary and junior secondary schools (NERDC style).
export const STANDARD_GRADE_BANDS = Object.freeze([
  { grade: "A", min: 70, remark: "Excellent" },
  { grade: "B", min: 60, remark: "Very good" },
  { grade: "C", min: 50, remark: "Credit" },
  { grade: "D", min: 45, remark: "Pass" },
  { grade: "E", min: 40, remark: "Fair" },
  { grade: "F", min: 0, remark: "Fail" }
]);

// WAEC/NECO-style scheme often adopted by senior secondary schools.
export const WAEC_GRADE_BANDS = Object.freeze([
  { grade: "A1", min: 75, remark: "Excellent" },
  { grade: "B2", min: 70, remark: "Very good" },
  { grade: "B3", min: 65, remark: "Good" },
  { grade: "C4", min: 60, remark: "Credit" },
  { grade: "C5", min: 55, remark: "Credit" },
  { grade: "C6", min: 50, remark: "Credit" },
  { grade: "D7", min: 45, remark: "Pass" },
  { grade: "E8", min: 40, remark: "Pass" },
  { grade: "F9", min: 0, remark: "Fail" }
]);

// Most Nigerian schools split a term's marks into continuous assessment
// (two CAs) and an examination, totalling 100.
export const DEFAULT_ASSESSMENT_COMPONENTS = Object.freeze([
  { name: "First CA", kind: "Continuous assessment", maxScore: 20 },
  { name: "Second CA", kind: "Continuous assessment", maxScore: 20 },
  { name: "Examination", kind: "Examination", maxScore: 60 }
]);

/** "2026/2027" is valid; "2026/2028", "2026-2027" and "26/27" are not. */
export function isValidAcademicSession(value) {
  const match = typeof value === "string" ? value.trim().match(/^(\d{4})\/(\d{4})$/) : null;
  return Boolean(match) && Number(match[2]) === Number(match[1]) + 1;
}

/**
 * Nigerian sessions start in September. September-December belongs to the
 * session that begins that year; January-August belongs to the one that began
 * the year before.
 */
export function academicSessionFor(date = new Date()) {
  const year = date.getFullYear();
  const start = date.getMonth() >= 8 ? year : year - 1;
  return `${start}/${start + 1}`;
}

/** Recent sessions, newest first, for pickers (e.g. ["2026/2027", "2025/2026", ...]). */
export function recentAcademicSessions(date = new Date(), count = 3) {
  const [start] = academicSessionFor(date).split("/").map(Number);
  return Array.from({ length: count }, (_, i) => `${start - i}/${start - i + 1}`);
}

/** 1 -> "1st", 2 -> "2nd", 11 -> "11th", 23 -> "23rd". */
export function ordinal(n) {
  if (!Number.isInteger(n) || n < 1) return "";
  const rem100 = n % 100;
  if (rem100 >= 11 && rem100 <= 13) return `${n}th`;
  return `${n}${({ 1: "st", 2: "nd", 3: "rd" })[n % 10] ?? "th"}`;
}

/**
 * Subjects commonly taught in Nigerian schools. `level` is the school level
 * the subject is restricted to, or null when it is taught across levels.
 * Schools can add, rename or deactivate any of these after setup.
 */
export const DEFAULT_SUBJECTS = Object.freeze([
  { code: "ENG", name: "English Language", level: null },
  { code: "MTH", name: "Mathematics", level: null },
  { code: "CIV", name: "Civic Education", level: null },
  { code: "CRS", name: "Christian Religious Studies", level: null },
  { code: "IRS", name: "Islamic Religious Studies", level: null },
  { code: "YOR", name: "Yoruba Language", level: null },
  { code: "IGB", name: "Igbo Language", level: null },
  { code: "HAU", name: "Hausa Language", level: null },
  { code: "CMP", name: "Computer Studies", level: null },
  { code: "PHE", name: "Physical and Health Education", level: null },
  { code: "CCA", name: "Cultural and Creative Arts", level: null },
  { code: "AGR", name: "Agricultural Science", level: null },
  { code: "BSC", name: "Basic Science", level: "Primary" },
  { code: "SOS", name: "Social Studies", level: "Primary" },
  { code: "BST", name: "Basic Technology", level: "JSS" },
  { code: "BUS", name: "Business Studies", level: "JSS" },
  { code: "HEC", name: "Home Economics", level: "JSS" },
  { code: "BIO", name: "Biology", level: "SSS" },
  { code: "CHM", name: "Chemistry", level: "SSS" },
  { code: "PHY", name: "Physics", level: "SSS" },
  { code: "FMT", name: "Further Mathematics", level: "SSS" },
  { code: "LIT", name: "Literature in English", level: "SSS" },
  { code: "GOV", name: "Government", level: "SSS" },
  { code: "ECO", name: "Economics", level: "SSS" },
  { code: "GEO", name: "Geography", level: "SSS" },
  { code: "ACC", name: "Financial Accounting", level: "SSS" }
]);
