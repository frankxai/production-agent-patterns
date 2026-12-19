import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const state = await mkdtemp(join(tmpdir(), "agentkit-evidence-"));
const token = randomBytes(24).toString("hex");

async function stop(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const closed = once(child, "exit");
  child.kill("SIGTERM");
  const finished = await Promise.race([closed.then(() => true), delay(3000, false, { ref: false })]);
  if (!finished) { child.kill("SIGKILL"); await closed; }
}

async function withRuntime(check) {
  const child = spawn(process.execPath, [
    "node_modules/wrangler/bin/wrangler.js", "dev",
    "--local", "--ip", "127.0.0.1", "--port", "0", "--inspector-port", "0",
    "--persist-to", state, "--show-interactive-dev-session=false", "--var", "STARTER_TOKEN:" + token,
  ], { cwd: root, env: { ...process.env, WRANGLER_SEND_METRICS: "false" } });
  let log = "";
  child.stdout.on("data", (data) => { log = (log + data).slice(-16000); });
  child.stderr.on("data", (data) => { log = (log + data).slice(-16000); });

  try {
    let origin;
    const deadline = Date.now() + 25000;
    while (!origin && child.exitCode === null && Date.now() < deadline) {
      const port = /Ready on http:\/\/127\.0\.0\.1:(\d+)/.exec(log)?.[1];
      if (port && port !== "0") origin = "http://127.0.0.1:" + port;
      else await delay(120);
    }
    assert.ok(origin, "Wrangler did not start on a local ephemeral port");
    return await check(origin);
  } catch (error) {
    console.error(log.replaceAll(token, "[local-test-token]"));
    throw error;
  } finally {
    await stop(child);
  }
}

const packet = {
  release: "worker-example",
  key: "runtime-smoke",
  checks: [{ id: "build", state: "pass", detail: "Bundle created." }],
};

function submit(origin, payload, secret = token) {
  return fetch(origin + "/api/reviews", {
    method: "POST",
    headers: { Authorization: "Bearer " + secret, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(7000),
  });
}

try {
  const receipt = await withRuntime(async (origin) => {
    const health = await fetch(origin + "/health", { signal: AbortSignal.timeout(5000) });
    assert.equal((await health.json()).mode, "fixture");
    assert.equal((await submit(origin, packet, "invalid")).status, 401);
    const concurrent = await Promise.all(Array.from({ length: 4 }, () => submit(origin, packet)));
    assert.deepEqual(concurrent.map((response) => response.status).sort(), [200, 200, 200, 201]);
    const responses = await Promise.all(concurrent.map((response) => response.json()));
    const { report } = responses.find((response) => !response.replayed);
    assert.equal(report.decision, "pending");
    assert.deepEqual(report.policy, { id: "cloudflare-release-v1", missingChecks: ["tests", "authorization", "rollback"] });
    assert.ok(responses.every((response) => response.report.createdAt === report.createdAt));
    assert.equal((await submit(origin, { ...packet, release: "conflicting-change" })).status, 409);
    const ready = await submit(origin, {
      ...packet, key: "ready-fixture",
      checks: ["build", "tests", "authorization", "rollback"].map((id) => ({ id, state: "pass", detail: "Fixture passed." })),
    });
    assert.equal(ready.status, 201);
    assert.equal((await ready.json()).report.decision, "ready_for_review");
    return report;
  });

  await withRuntime(async (origin) => {
    const response = await submit(origin, packet);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { report: receipt, replayed: true });
  });
  console.log("Workerd passed denial, four-way replay, incomplete policy, changed-payload conflict, complete policy and persistence across restart.");
} finally {
  await rm(state, { recursive: true, force: true });
}
