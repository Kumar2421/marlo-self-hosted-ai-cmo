# Marlo MCP integration plan

Status: slice 1 built on branch `feat/mcp-server` (not merged, not deployed). Slices 2 to 6 are plan only. Written 2026-12-26.

Goal: everything a Marlo user can do in the dashboard today (look things up, run audits, draft content, find leads, raise a fix PR) can also be done from ChatGPT, Claude, Grok, Claude Code and similar assistants, over one connection, with the same credits and the same approval rules.

## Decisions made (owner, 2026-12-26)

| Question | Decision |
|---|---|
| Sign-in | OAuth first (API keys are not in v1) |
| Powers | Read, drafts, and publish with a confirmation on every call |
| Where | Hosted only. Self-host keeps the existing `marlo-mcp` public audit |
| First tools | The 9 existing lookups, Business tab summary, run SEO audit, drafts (posts, replies, outreach), leads search, and raising a fix PR from an audit finding |

## What Okara does (public pages only; their tool names are behind sign-in and were not seen)

- One endpoint, `https://okara.ai/api/mcp`, streamable HTTP. Listed in the ChatGPT and Claude connector directories, so setup is "search Okara, click Connect".
- OAuth 2.1 with PKCE, dynamic client registration and client-ID metadata documents. Four scopes: `mcp:read`, `mcp:write`, `mcp:publish`, `mcp:spend`. Static API keys exist as a fallback.
- Publishing is off until the user turns it on. Ads are created paused and spending needs its own permission and a confirmation every time.
- One sign-in reaches every project the user owns or is shared on. The assistant asks which project.
- Calls use the normal credit balance (1 credit per lookup). Failed calls are not charged.
- Settings → MCP lists connections and revokes them instantly. Chat actions and dashboard actions share one history.
- Their `/docs/mcp` page is a docs-search server, not the product connector.

Marlo has no ad spending, so there is no `spend` level. Credits are consumed by the `write` level.

## What Marlo already has that this reuses

- A secure read-only tool layer: 9 named tools (`lib/domain/chat/tools.ts`) over a scoped gateway (`lib/domain/assistant/gateway/`) with argument validation, an untrusted-text wrapper and an audit trail. Already callable with explicit `{userId, projectId}`.
- Credits (`lib/credits.ts`: `spendCredits`, `withRefund`) need only a user id.
- A two-step fix flow: `prepare` (preview, never writes) then `apply` (opens the PR, never merges), joined by a single-use ticket bound to user, project, finding and a hash of the exact changes (`lib/domain/codefix/ticket.ts`).
- An actions/approval domain (`lib/domain/actions/`).
- Business tab domain functions that are already explicit-argument.

## Design

### Server
- New route `app/api/mcp/route.ts`, stateless streamable HTTP, built on `@modelcontextprotocol/sdk` (already a dependency of `packages/marlo-mcp`). Check that the installed SDK version ships a web-standard (fetch-style) streamable HTTP transport that runs in a Next route handler.
- Publish protected-resource metadata at `/.well-known/oauth-protected-resource` pointing at Supabase Auth as the authorization server, and answer 401 with a `WWW-Authenticate` header that links to it.
- Hosted only. In self-host mode the route returns 404.

### Sign-in: Supabase Auth OAuth 2.1 server (do not hand-build OAuth)
Supabase Auth can be the OAuth server for an MCP server (beta, all plans, no extra charge; sign-ins count toward monthly active users). It gives discovery, PKCE, dynamic client registration, refresh rotation, and `getUserGrants` / `revokeGrant`.
- Owner steps: enable it under Authentication → OAuth Server, set the consent path, decide on dynamic client registration.
- We build the consent page (`/oauth/consent`): shows client name and redirect host, what each level allows, Approve and Deny (`getAuthorizationDetails`, `approveAuthorization`, `denyAuthorization`).
- Token check in the route: verify the JWT against the project's JWKS and check issuer and audience. Require the `client_id` claim so that an ordinary browser session token is not accepted as an MCP token.

### Permission levels: our own table (Supabase has no custom scopes)
Supabase OAuth supports only `openid email profile phone`, so Okara's `mcp:*` scopes cannot be copied. Instead:
- New table `mcp_grants (user_id, client_id, client_name, level, created_at, updated_at, revoked_at)`, RLS on, service role only. One `level` column holds read, write or publish; publish is an explicit upgrade, never the default.
- Levels: `read` (lookups, summaries), `write` (audits, drafts, lead search, fix previews; spends credits), `publish` (send outreach email, open fix PR). Publish is off by default and turned on per connection in Settings → MCP.
- Every tool carries a required level. The level is read from the table on every call, so a change or revoke takes effect immediately. A guard test fails if any tool lacks a level.

### Project selection
The active project is a per-user database row, not a cookie, so MCP cannot rely on it. Every tool that touches project data takes `project_id`. `list_projects` comes first. The server checks `projects.owner_id = userId` on each call (shared projects only if Marlo has them; today it does not).

### Data access and credits
- Reads: a Supabase client created with the user's bearer token, so row-level security applies, plus the gateway's explicit `user_id`/`project_id` filters. The Supabase docs do not state that a token-built client enforces RLS, so this gets a live test (two users, cross-read must return nothing).
- Writes and credits: service client with the `userId` taken only from the verified token, never from tool arguments (credits trust whatever id they are given).
- Rate limit per user and per client, like the chat's 12 per minute.

### Confirmation for anything that goes out
An LLM can call `apply` itself, so a ticket alone is not human consent. Publish tools never execute on the assistant's say-so:
1. `prepare_fix` (write level) returns the preview and a single-use ticket. Nothing is written.
2. `open_fix_pr` / `send_outreach_email` (publish level) re-check the ticket and create a pending approval item in the existing actions queue, then return "waiting for your approval in Marlo". The human approves in the dashboard, and only then does the PR open or the email send.
3. Later upgrade: if the client supports MCP elicitation, ask for the approval inline. Support differs between ChatGPT, Claude and Grok, so the dashboard approval is the guaranteed path.
Nothing merges a PR. Email sending keeps its existing unsubscribe and daily-cap rules.

### Untrusted content
Crawled titles, lead names and evidence can contain instructions. Reuse `chat/untrusted.ts` for every tool result, and set MCP tool annotations (read-only, destructive, open-world) honestly so clients can prompt correctly.

## Tools

| Tool | Level | Source |
|---|---|---|
| `list_projects` | read | new |
| `get_search_summary`, `list_opportunities`, `list_findings`, `get_finding`, `list_actions_and_outcomes`, `list_leads`, `get_geo_status`, `get_audit_summary`, `list_competitors` | read | existing chat tools |
| `get_business_summary` | read | Business tab domain |
| `run_seo_audit` | write (5 credits) | extract from `agents/seo/audit` |
| `search_leads` | write (credits, daily lead cap) | extract from `agents/leads/search` |
| `draft_reddit_replies`, `draft_x_post`, `draft_linkedin_post` | write (credits) | extract from the social generate/save routes |
| `draft_outreach_email` | write | extract from leads outreach plan |
| `prepare_fix` | write (code_fix credits) | extract from `codefix/finding/prepare` |
| `open_fix_pr` | publish + approval | `codefix/finding/apply` and ticket |
| `send_outreach_email` | publish + approval | `leads/send-email` handler |

Not in v1: CMS publishing, GEO runs, competitor comparison documents, Business tab writes, shared-project access.

## Refactor needed (found by reading the routes)
The routes get the user from the browser cookie (`createClient().auth.getUser()`) and mix persistence into the route body. Each needs its core pulled into a function taking `(db, userId, projectId, ...)`, with the route reduced to auth plus a call. Behavior stays the same and the existing tests must still pass.
- Already callable: chat gateway, credits, ticket redeem/issue, Business domain functions, `SEOAgent.audit`.
- Extract: audit persistence (`seo/audit` route), `resolveFixRequest` hosted branch (`codefixFindingServer.ts`), Reddit/X/LinkedIn generate and save, lead search wiring, `outreachContext`.
- X and LinkedIn generate routes were not read yet; the same pattern is assumed.

## Slice 1 status (built, 2026-12-26)
Done and verified locally: `/api/mcp` (stateless streamable HTTP), `/.well-known/oauth-protected-resource` (root and `/api/mcp` path), `/oauth/consent` page and `/api/oauth/consent`, `mcp_grants` migration (not applied anywhere), `list_projects` plus the 9 read tools, token check, origin check, rate limits. 2535 of 2535 tests, eslint and tsc clean. Probed on a local server: discovery 200 at both paths, no token gives 401 with the `WWW-Authenticate` challenge, garbage and forged tokens give 401, a foreign Origin gives 403, signed-out consent redirects to login.

Not verified: a real sign-in with any assistant, the two-user row-level-security test, ChatGPT acceptance of Supabase tokens. Known gaps: Google sign-in does not carry the return-to page (email and password does); Settings → MCP (list, raise to publish, revoke) is slice 2 and revoke must also call Supabase `revokeGrant`, otherwise a client with Supabase consent re-authorizes silently and is then refused.

Owner setup still needed: apply the migration; enable Authentication → OAuth Server in Supabase with authorization path `/oauth/consent`; allow dynamic client registration; set `NEXT_PUBLIC_APP_URL=https://app.marlo.mlforge.in` in Vercel (the discovery document and Origin check read it).

## Build order (one branch and PR per slice; merge only on your explicit yes)
0. Owner setup: enable Supabase OAuth server, consent path, dynamic registration. Confirm RLS with a token-built client.
1. Foundation: `/api/mcp`, metadata, token check, `mcp_grants`, consent page, project check, audit log, rate limit, `list_projects` and the 9 read tools. Test with `claude mcp add --transport http` and the MCP Inspector.
2. Settings → MCP page: connections, level and publish switch, revoke, copy link.
3. Refactor and add `get_business_summary` and `run_seo_audit`.
4. Social and outreach drafts, then leads search.
5. `prepare_fix`, `open_fix_pr`, `send_outreach_email` with the approval queue.
6. Docs: README, `marlo-mcp` README, and a "Connect your assistant" card. Directory listing for ChatGPT and Claude only after review of their requirements.

Implementation slices go to Haiku sub-agents on separate branches, with my review and the full test suite before each push.

## Risks and things not yet verified
- Supabase OAuth server is beta. Its documented scopes are fixed; the design above does not depend on custom scopes.
- Okara advertises client-ID metadata documents. Supabase's docs list dynamic registration only. Whether ChatGPT's connector flow accepts that is unverified; Claude's custom connector uses dynamic registration.
- Dynamic registration lets any client register. Mitigation: the consent page shows the client name and redirect host, plus a registration rate limit.
- Whether a token-built Supabase client enforces RLS is not stated in the docs. It needs a test before reads rely on it.
- Hosted only means self-host users get nothing beyond the public audit. Revisit after the hosted version works.
- Each tool call that spends credits needs the same refund-on-failure behavior as the dashboard (`withRefund`).

## ChatGPT and Claude directories (read from OpenAI's plugin docs, 2026-12-26)

Owner decision: follow Okara, so a directory listing is a goal, after the connector works.

What ChatGPT requires of an authenticated MCP server (developers.openai.com/plugins/build/auth):
- Protected resource metadata on the MCP server, and OAuth server metadata that includes `S256` PKCE support. Both are planned.
- It can register itself by dynamic client registration, by a client-ID metadata document, or as a predefined OAuth client. Supabase's documented route is dynamic registration, which ChatGPT supports.
- It sends a `resource` parameter during sign-in and expects the issued token to be bound to it; the docs say a token without the expected audience should be rejected. Supabase tokens carry audience `authenticated`, not our server's address, and the docs do not say Supabase echoes `resource`. **This is the open risk.**
- Redirect URIs are fixed ChatGPT URLs (`chatgpt.com/connector/oauth/{id}` or the stable `connector_platform_oauth_redirect`); a predefined client must allowlist them.

What a public listing needs (developers.openai.com/plugins/deploy/app-review):
- Identity verification of the publisher (individual or business) in the OpenAI Platform dashboard, and the `api.apps.write` permission.
- A public HTTPS domain, no local endpoint, a company URL and a privacy policy URL, a logo and description, test prompts with expected results, and a **demo account that needs no MFA** so reviewers can sign in.
- Honest tool annotations (`readOnlyHint` etc.); the review scans them and a mismatch is a rejection reason.
- Projects with EU data residency cannot submit MCP plugins.
- Private or workspace-only use goes through a custom connector instead, which needs no review.

Decision gate after slice 1: test Claude Code, a Claude custom connector and a ChatGPT custom connector against the Supabase-issued tokens. If ChatGPT rejects tokens that lack the `resource` audience, the fallback is Okara's design: our own small authorization server in the Next app (authorize, token, register, consent) that mints tokens with our server as audience. That is a larger build, so it waits for evidence. Claude's directory requirements were not read yet.

## Owner answers (2026-12-26)
1. Same credits as the dashboard action, through the same `spendCredits` path. Billing enforcement is off today, so nothing new blocks anyone now.
2. Directory listing is wanted, following Okara (section above).
3. Start slice 1 with Haiku sub-agents on a separate branch.

## Open question
Should anyone besides the project owner be able to use a project through MCP? Assumed no, because Marlo has no project sharing today.

## Mail through MCP (planning only, nothing built)

### What Marlo does today (read from code, not run)
- Hosted users connect their own Gmail with Google sign-in. Scopes asked: `gmail.send`, `gmail.readonly`, `userinfo.email`. Tokens live in Supabase Vault. Full mailbox access (`https://mail.google.com/`) is never asked and is not needed. `gmailCapabilities` reads the granted scopes, because Google lets people untick boxes.
- Mail leaves from the user's own address and lands in their Sent folder. Thread and message ids are stored on the lead.
- Sending is lead-bound. `POST /api/agents/leads/send-email` takes saved lead ids, never a free address. The server re-plans every send: unsubscribe list, one mail per person per 30 days, 25 a day per user across projects, guessed addresses only if accepted, and it refuses to send without a signing secret and app URL (every mail carries an unsubscribe link). A test send goes only to the user's own address. 1 credit per 5 mails, tracked, not blocking while billing is off.
- Replies: "Check replies" reads the stored threads (`gmail.readonly`), spots "stop" requests, and drafts a follow-up. A human reviews it before anything is sent. There is no autonomous send.
- So "send a direct mail to any address" does not exist today. It is only "send to a lead".

### Plan for MCP
| Tool | Level | What it does |
|---|---|---|
| `get_outreach_status` | read | Gmail connected, can send / can read, sent today, remaining of 25. No mail content. |
| `draft_outreach_email` | write | Subject and body for one lead, plus the server's plan result (would it be blocked and why). Sends nothing. |
| `request_outreach_send` | publish | Stores subject, body, template and lead ids as a pending send and returns "waiting for your approval in Marlo". Sends nothing. |
| `list_outreach_replies` | write | Replies on threads Marlo itself sent, wrapped as untrusted text. Never the general inbox. |

Rules:
- The assistant never sends. A human approves in the dashboard, and only then the existing `handleSend` runs. The server re-plans at approval time, so caps, stop list and 30-day rule still decide. Reason: an assistant reads lead names, web pages and replies, which are untrusted text. If it could send from the user's real address, one injected sentence could mail anyone, hurt the user's sender reputation, or leak data.
- Correction to the earlier plan: the existing actions queue cannot hold an email. `Action` requires a `findingId` and `ACTION_TYPES` are all SEO fixes. Mail approval needs its own small table (`mcp_pending_sends`: user, project, lead ids, subject, body, template, content hash, status, expires after 24 h; RLS on, service role only) and one dashboard card in the Leads panel showing the exact mail with Approve and Reject. Approval is the cookie-session owner only, never an MCP token.
- Publish level stays off until `request_outreach_send` exists, as already planned.
- No new Google scope. Self-host has no MCP.

### Risks to settle before building
1. Google verification. `gmail.readonly` is a restricted scope. Public use beyond 100 users needs Google's OAuth verification and a security assessment. If the consent screen is in "Testing", refresh tokens expire after 7 days and mail silently stops working. The owner has to check the consent screen status in Google Cloud. Not verifiable from this repo.
2. Lead-bound or not. Sending to a typed address would bypass the unsubscribe and repeat rules. Safer: a typed address becomes a lead first, then the same rules apply. Replying inside an existing thread (a person who wrote to the user) is a different case and could skip the unsubscribe footer.
3. Replies expose private mail. Limited to our own sent threads and marked untrusted.

### Decisions (2026-12-26)
- Google consent screen is in "Testing". Gmail refresh tokens expire after 7 days and only listed test users (max 100) can connect. Before any outside user relies on mail, the app needs Google's OAuth verification (restricted scope `gmail.readonly`, so a security assessment too). Until then MCP mail is built and tested with the owner's account only.
- Mail stays lead-bound. A typed address is saved as a lead first (source "manual"), then the same unsubscribe, 30-day, daily-cap and signing rules apply. Replies inside an existing thread are a later, separate tool.
- `request_outreach_send` only queues; the owner approves in the dashboard.
