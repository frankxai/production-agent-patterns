import { Agent, getAgentByName } from "agents";
import { InvalidReview, parseReview, reviewRelease } from "./review.js";

const json = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export class ReleaseEvidenceAgent extends Agent {
  onStart() {
    this.ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS reports (id TEXT PRIMARY KEY, request TEXT NOT NULL, result TEXT NOT NULL)"
    );
  }

  find(key) {
    const [row] = this.ctx.storage.sql.exec("SELECT result FROM reports WHERE id = ?", key).toArray();
    return row ? JSON.parse(row.result) : null;
  }

  add(request) {
    return this.ctx.storage.transactionSync(() => {
      const sql = this.ctx.storage.sql;
      const serialized = JSON.stringify(request);
      const [prior] = sql.exec("SELECT request, result FROM reports WHERE id = ?", request.key).toArray();
      if (prior) return prior.request === serialized
        ? { report: JSON.parse(prior.result), replayed: true }
        : { error: "idempotency_conflict" };
      const [{ count }] = sql.exec("SELECT count(*) AS count FROM reports").toArray();
      if (count >= 128) return { error: "starter_capacity" };
      const report = { id: request.key, createdAt: new Date().toISOString(), ...reviewRelease(request) };
      sql.exec("INSERT INTO reports VALUES (?, ?, ?)", request.key, serialized, JSON.stringify(report));
      return { report, replayed: false };
    });
  }
}

async function authorized(request, secret) {
  const header = request.headers.get("authorization") ?? "";
  if (typeof secret !== "string" || secret.length < 24 || header.length > 512 || !header.startsWith("Bearer ")) return false;
  const encoder = new TextEncoder();
  const [supplied, expected] = await Promise.all([header.slice(7), secret].map(
    (value) => crypto.subtle.digest("SHA-256", encoder.encode(value)).then((digest) => new Uint8Array(digest))
  ));
  let difference = 0;
  for (let index = 0; index < supplied.length; index++) difference |= supplied[index] ^ expected[index];
  return difference === 0;
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === "/health" && request.method === "GET") return json({ ok: true, service: "starlight-agentkit-starter", mode: "fixture" });
    const reportId = /^\/api\/reviews\/([a-z0-9][a-z0-9._-]{0,63})$/i.exec(pathname)?.[1];
    const create = pathname === "/api/reviews" && request.method === "POST";
    if (!(reportId && request.method === "GET") && !create) return json({ error: "not_found" }, 404);
    if (!await authorized(request, env.STARTER_TOKEN)) return json({ error: "unauthorized" }, 401);
    const agent = await getAgentByName(env.RELEASE_EVIDENCE, "release-evidence");
    if (!create) {
      const report = await agent.find(reportId);
      return report ? json({ report }) : json({ error: "not_found" }, 404);
    }
    try {
      const reader = request.body?.getReader();
      if (!reader) return json({ error: "invalid_body" }, 400);
      const decoder = new TextDecoder();
      let size = 0;
      let body = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 16000) {
          await reader.cancel();
          return json({ error: "body_too_large" }, 413);
        }
        body += decoder.decode(value, { stream: true });
      }
      const result = await agent.add(parseReview(JSON.parse(body + decoder.decode())));
      if (result.error) return json(result, 409);
      return json(result, result.replayed ? 200 : 201);
    } catch (error) {
      if (error instanceof InvalidReview || error instanceof SyntaxError) return json({ error: "invalid_review", message: error.message }, 400);
      return json({ error: "review_failed" }, 503);
    }
  }
};
