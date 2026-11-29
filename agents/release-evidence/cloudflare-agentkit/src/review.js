import releasePolicy from "./release-policy.json" with { type: "json" };

const states = new Set(["pass", "fail", "pending"]);
const identifier = /^[a-z0-9][a-z0-9._-]{0,63}$/i;

export class InvalidReview extends Error {}

export function parseReview(value) {
  if (!value || typeof value !== "object" || typeof value.release !== "string" ||
      !identifier.test(value.release) || typeof value.key !== "string" || !identifier.test(value.key) ||
      !Array.isArray(value.checks) || value.checks.length < 1 || value.checks.length > 24) {
    throw new InvalidReview("Supply a release, an idempotency key and 1 to 24 checks.");
  }
  const ids = new Set();
  const checks = value.checks.map((check) => {
    if (!check || typeof check !== "object" || typeof check.id !== "string" || !identifier.test(check.id) ||
        ids.has(check.id) || !states.has(check.state) || typeof check.detail !== "string" ||
        check.detail.trim().length === 0 || check.detail.length > 240) {
      throw new InvalidReview("Every check requires a unique ID, pass/fail/pending state and evidence of up to 240 characters.");
    }
    ids.add(check.id);
    return { id: check.id, state: check.state, detail: check.detail.trim() };
  });
  checks.sort((left, right) => left.id < right.id ? -1 : Number(left.id > right.id));
  return { release: value.release, key: value.key, checks };
}

const guidanceByCheck = new Map(releasePolicy.requiredChecks.map(({ id, instruction, source }) =>
  [id, { instruction, source }],
));

function nextAction(check, action, evidence) {
  const guidance = guidanceByCheck.get(check);
  return {
    check,
    action,
    ...(evidence === undefined ? {} : { evidence }),
    ...(guidance ? { guidance } : {}),
  };
}

export function reviewRelease(request) {
  const failures = request.checks.filter((check) => check.state === "fail");
  const pending = request.checks.filter((check) => check.state === "pending");
  const submitted = new Set(request.checks.map(({ id }) => id));
  const missingChecks = releasePolicy.requiredChecks.map(({ id }) => id).filter((id) => !submitted.has(id));
  const passing = request.checks.length - failures.length - pending.length;
  const decision = failures.length ? "blocked" : pending.length || missingChecks.length ? "pending" : "ready_for_review";
  return {
    release: request.release,
    decision,
    policy: { id: releasePolicy.id, missingChecks },
    checks: request.checks,
    summary: { passing, failed: failures.length, pending: pending.length },
    nextActions: [
      ...failures.map(({ id, detail }) => nextAction(id, "resolve_failure", detail)),
      ...pending.map(({ id, detail }) => nextAction(id, "collect_evidence", detail)),
      ...missingChecks.map((id) => nextAction(id, "collect_evidence")),
    ],
  };
}
