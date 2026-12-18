# Starlight AgentKit Starter

A Cloudflare Agents SDK reference you can run without an inference account. The release evidence agent turns test and approval evidence into a persisted decision, an evidence summary, and ordered next actions. A decision of `ready_for_review` means every submitted check passed and a human can review the packet.

## Install and run locally

Requires Node.js 22 or later.

```sh
git clone https://github.com/frankxai/production-agent-patterns.git
cd production-agent-patterns/agents/release-evidence/cloudflare-agentkit
npm ci
npm test
npm run check:deploy
export STARTER_TOKEN="$(openssl rand -hex 24)"
printf 'STARTER_TOKEN=%s\n' "$STARTER_TOKEN" > .dev.vars
npm run dev
```

The local Worker listens at `http://127.0.0.1:8787`. In another shell, load the generated local token and submit the example packet.

```sh
. ./.dev.vars
curl -fsS http://127.0.0.1:8787/health
curl -fsS http://127.0.0.1:8787/api/reviews \
  -H "Authorization: Bearer $STARTER_TOKEN" \
  -H 'Content-Type: application/json' \
  --data-binary @examples/release.json
curl -fsS http://127.0.0.1:8787/api/reviews/checkout-check-01 \
  -H "Authorization: Bearer $STARTER_TOKEN"
```

The sample returns decision `blocked`, one failed check, and one pending check. Replaying an identical packet returns the existing report with `replayed: true`. Reusing its key for changed evidence returns HTTP 409. Revalidate updated evidence with a new key.

## Runtime and scope

The Worker verifies the bearer secret before resolving a fixed, named agent. The official Cloudflare Agents SDK runs the agent inside a SQLite Durable Object. A single transaction checks idempotency and stores each immutable report. Keep evidence references short and avoid embedding credentials or customer data in the packet.

The starter uses a single shared secret and one 128-report evidence ledger. Wrangler stores reports locally under `.wrangler/state`. The local fixture and deployment dry run make zero model calls. For a remote installation, configure your own route, create the Worker secret with `npx wrangler secret put STARTER_TOKEN`, and deploy through your own account after declaring your budget. The template disables public Workers and preview URLs by default. Remote requests and Durable Object storage use Cloudflare's applicable plan.

[Cloudflare Agents SDK](https://developers.cloudflare.com/agents/) · [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) · [Apache-2.0](../../../LICENSE)
