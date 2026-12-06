import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("./app.js", import.meta.url), "utf8");
const css = readFileSync(new URL("./app.css", import.meta.url), "utf8");

test("promotion workflow previews eligible active learners and requires distinct classes", () => {
  assert.match(app, /promotionSource/);
  assert.match(app, /promotionTarget/);
  assert.match(app, /student\.className === source && student\.status === "active"/);
  assert.match(app, /source === target/);
  assert.match(app, /promotionButton\.disabled/);
});

test("promotion requires explicit confirmation and updates only eligible demo learners", () => {
  assert.match(app, /window\.confirm/);
  assert.match(app, /eligible\.forEach\(student => \{ student\.className = target; \}\)/);
  assert.match(app, /demo session only/);
  assert.match(app, /no permanent academic history is created and D1 is not updated/);
});

test("promotion dialog is styled for narrow screens", () => {
  assert.match(css, /student-page-actions/);
  assert.match(css, /promotion-preview/);
  assert.match(css, /@media\(max-width:520px\)/);
});
