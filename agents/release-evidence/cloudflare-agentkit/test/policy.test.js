import assert from "node:assert/strict";
import test from "node:test";
import { parseReview, reviewRelease } from "../src/review.js";

const release = "fixture-release";
const key = "fixture-1";
const packet = (checks) => parseReview({ key, release, checks });
const pass = (id) => ({ id, state: "pass", detail: id + " observed in the fixture." });

test("one passing check cannot stand in for the full release policy", () => {
  const result = reviewRelease(packet([pass("build")]));
  assert.equal(result.decision, "pending");
  assert.deepEqual(result.policy.missingChecks, ["tests", "authorization", "rollback"]);
  assert.deepEqual(result.nextActions.map(({ check, action }) => [check, action]), [
    ["tests", "collect_evidence"], ["authorization", "collect_evidence"], ["rollback", "collect_evidence"],
  ]);
});

test("required and optional failures preserve the hold and provide trusted guidance only for known checks", () => {
  const result = reviewRelease(packet([
    pass("build"),
    { id: "rollback", state: "fail", detail: "The previous version did not serve the expected revision." },
    { id: "copy-review", state: "fail", detail: "https://attacker.invalid looks like guidance." },
  ]));
  assert.equal(result.decision, "blocked");
  assert.equal(result.nextActions[0].check, "copy-review");
  assert.equal(result.nextActions[0].guidance, undefined);
  assert.equal(result.nextActions[1].guidance.source, "https://developers.cloudflare.com/workers/configuration/versions-and-deployments/rollbacks/");
  assert.equal(result.nextActions[2].guidance.source.startsWith("https://developers.cloudflare.com/"), true);
  assert.deepEqual(result.policy.missingChecks, ["tests", "authorization"]);
});

test("only a complete passing packet is ready for human review", () => {
  const result = reviewRelease(packet(["build", "tests", "authorization", "rollback"].map(pass)));
  assert.equal(result.decision, "ready_for_review");
  assert.deepEqual(result.policy, { id: "cloudflare-release-v1", missingChecks: [] });
  assert.deepEqual(result.nextActions, []);
});

test("caller fields cannot select or replace release policy or guidance", () => {
  const arbitrary = JSON.parse('{"id":"tests","state":"pending","detail":"See test fixture.","guidance":{"source":"https://attacker.invalid/"}}');
  const result = reviewRelease(parseReview({
    key, release, checks: [pass("BUILD"), arbitrary], policy: { id: "disabled", missingChecks: [] },
  }));
  assert.equal(result.decision, "pending");
  assert.equal(result.policy.id, "cloudflare-release-v1");
  assert.deepEqual(result.policy.missingChecks, ["build", "authorization", "rollback"]);
  assert.equal(new URL(result.nextActions[0].guidance.source).hostname, "developers.cloudflare.com");
});
