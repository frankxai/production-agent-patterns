import assert from "node:assert/strict";
import test from "node:test";
import { InvalidReview, parseReview, reviewRelease } from "../src/review.js";
import packet from "../examples/release.json" with { type: "json" };

test("failed evidence takes precedence and preserves the operator's next actions", () => {
  const result = reviewRelease(parseReview(packet));
  assert.equal(result.decision, "blocked");
  assert.deepEqual(result.summary, { passing: 1, failed: 1, pending: 1 });
  assert.deepEqual(result.nextActions.map((item) => item.action), ["resolve_failure", "collect_evidence", "collect_evidence", "collect_evidence"]);
});

test("pending evidence remains visible and a passing build leaves a pending decision", () => {
  const [build, , rollback] = packet.checks;
  assert.equal(reviewRelease(parseReview({ ...packet, checks: [build, rollback] })).decision, "pending");
  assert.equal(reviewRelease(parseReview({ ...packet, checks: [build] })).decision, "pending");
});

test("invalid and ambiguous check inputs are refused", () => {
  assert.throws(() => parseReview({ ...packet, key: "unsafe/path" }), InvalidReview);
  assert.throws(() => parseReview({ ...packet, checks: [packet.checks[0], packet.checks[0]] }), InvalidReview);
  assert.throws(() => parseReview({ ...packet, checks: [{ id: "build", state: "unknown", detail: "source" }] }), InvalidReview);
});

test("check order alone does not change the canonical request", () => {
  assert.deepEqual(parseReview({ ...packet, checks: [...packet.checks].reverse() }), parseReview(packet));
});
