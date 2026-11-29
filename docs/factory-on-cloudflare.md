# Building a software factory on Cloudflare

A factory run is complete when a specified artifact passes independently
observed acceptance checks and has a recoverable release path. Persist the
mission ID, exact source revision, environment, principal, approval, budget
reservations, outputs and stop reason from intake through handoff.

## Architecture decisions

| Layer | Implementation and official guidance |
| --- | --- |
| Mission intake | Route authorized tasks to an Agents SDK Durable Object keyed by a trusted workspace and mission identity. Keep the durable state, leases and idempotency record here. Derive scope from authentication. [Agents runtime](https://developers.cloudflare.com/agents/) |
| Coordination | Start one Workflow for an approved mission. Persist each retryable checkpoint, use bounded retries, and make individual effects idempotent. Pause for a signed human event before release. Use Queues for fan-out with committed task IDs. [Cloudflare's Workflow rules](https://developers.cloudflare.com/workflows/build/rules-of-workflows/) |
| Agent harness | Use Pi for recoverable model-and-tool loops. Use OpenCode or a sandboxed coding CLI when the repository task needs a Linux toolchain. Keep one writer per worktree. Release state and permissions belong to the coordinator. [Harness comparison](https://developers.cloudflare.com/agents/harnesses/) · [Pi in a sandbox](https://developers.cloudflare.com/sandbox/coding-agents/pi/) |
| Execution isolation | Assign one disposable workspace per untrusted build. Broker repo and artifact access outside the assistant loop. Allow specific service bindings and network destinations, with no deployment or billing credentials inside the runner. Use Dynamic Workers only for a compatible isolated JavaScript workload. [Service bindings](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/) · [Dynamic Worker bindings](https://developers.cloudflare.com/dynamic-workers/usage/bindings/) |
| Model routing | Use capability-specific Workers AI routes selected by held-out acceptance. Pin exact model IDs for evaluation. Direct Workers AI and AI Gateway are distinct billing surfaces. Before retrying or switching routes, reserve the maximum approved charge for the attempt and reconcile the provider receipt after completion. Maintain an application stop switch and use provider caps where supported. [Cloudflare AI SDK provider](https://developers.cloudflare.com/agents/models/ai-sdk/) · [AI Gateway spend limits](https://developers.cloudflare.com/ai-gateway/features/spend-limits/) |
| Knowledge | Keep release rules and vetted guidance versioned in Git. Publish explicitly approved snapshots to R2 and index them with AI Search when needed. Resolve namespace and instance server-side from the authenticated principal. Every retrieval should identify its source revision, index state and corpus boundary. [AI Search namespaces](https://developers.cloudflare.com/ai-search/concepts/namespaces/) · [Namespace binding](https://developers.cloudflare.com/ai-search/api/namespaces/workers-binding/) |
| Verification | Run executable acceptance checks separately from the builder. Save the internal run receipt and redacted proof artifacts. Track application outcome alongside Workflow state. A platform instance can finish while the application reports a stop or rejected artifact. [Workers testing](https://developers.cloudflare.com/workers/testing/) · [Workers Logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/) |
| Delivery | Verify a scoped preview before promotion. Record the active version ID, isolated bindings, checks and rollback limits. A version rollback cannot guarantee reversal of data changes or external effects. [Gradual deployment](https://developers.cloudflare.com/workers/versions-and-deployments/gradual-deployments/) · [Rollbacks](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/) |

## Specialist workflow

A coordinator admits a ticket at a fixed SHA and sets a deadline, budget and
maximum concurrent work. A research agent retrieves approved evidence and
hands specific acceptance cases to a sandboxed builder. An independent verifier
runs those test cases and writes a release receipt against the resulting
commit. A design reviewer inspects the actual browser experience and records
unresolved visual or accessibility issues. The deployment owner accepts,
holds or rolls back using the existing production authority.

Reusing the same executor for multiple roles is suitable where it preserves
write isolation, separate evaluation and durable receipts. Use distinct model
families for model-based critique and deterministic checks for acceptance.

## Knowledge and evaluations

Reviewers should be able to replay a retrieval with the policy revision,
approved source identity and reference hash. Establish three controls before
connecting customer data: a known-answer query, an unsupported question that
must abstain, and an attempt to retrieve content scoped to a different tenant.
Corpus content cannot grant tool permissions. Keep untrusted submissions in
a separate intake store and generate guidance from approved material. An
unavailable or stale index must be visible in the receipt.

For each high-volume route, compare the fitter inexpensive model with a
strong alternative on the same fixed cases. Track acceptance, grounded
citations, scoped tool use, successful recovery, p95 time and reconciled cost
per accepted artifact. Include failed attempts in cost. Model advice,
test output, release authorization and customer acceptance are distinct facts.

For UI releases, use the exact deployed preview to exercise the primary
desktop and mobile journeys. Inspect typographic hierarchy, focus,
contrast, loading, failure and recovery. Preserve browser evidence at the
candidate SHA. Motion needs a reduced-motion path. Capture meaningful product
states that a customer can reproduce.

## First template

The [AgentKit release evidence starter](../agents/release-evidence/cloudflare-agentkit/)
contains a versioned, deterministic release policy, cited remediation guidance
and a local Worker runtime replay. It runs without Cloudflare account credentials
or inference. Its first audience is an agency that needs to hand a reviewed
Worker release to a client who owns the account.

The next deployment phase needs a reviewed preview, real auth, production
monitoring, isolated bindings and an authorized budget. Managed retrieval and
paid inference are optional upgrades with independent validation. Keep the
starter and its tests open so buyers can assess the boundaries. Commercial
delivery can add integration, compatibility maintenance and verified handoff
in the customer's own account.
