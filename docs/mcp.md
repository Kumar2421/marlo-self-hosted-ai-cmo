# Marlo MCP server (hosted)

Connect Claude, ChatGPT, Claude Code and other [MCP](https://modelcontextprotocol.io) assistants to your Marlo account, so you can ask about your site's findings, search data and leads in chat, and run an audit from chat.

This is the **hosted** server. For a one-page public audit with no account, or for a self-hosted Marlo, use the [`marlo-mcp`](../packages/marlo-mcp/README.md) package instead.

| | |
|---|---|
| Endpoint | `https://app.marlo.mlforge.in/api/mcp` (streamable HTTP) |
| Sign-in | OAuth 2.1 with PKCE, through your Marlo account |
| Manage | Settings → Integrations → **AI assistants** |

## Connect

**Claude Code**

```bash
claude mcp add --transport http marlo https://app.marlo.mlforge.in/api/mcp
```

**Claude, ChatGPT and other clients with custom connectors:** add a connector and paste the endpoint URL above.

Your assistant opens a Marlo page that shows who is asking for access and what each level allows. Sign in if asked, then choose **Approve**. Nothing is shared until you do.

Ask things like:

- "List my Marlo projects and tell me what to fix first on the main one."
- "Show the finding about the missing canonical tag and what I should change."
- "How did search traffic change in the last 28 days, and is the data current?"
- "Run a fresh SEO audit on my site." (uses credits, see below)

## What an assistant can do

Every tool except `list_projects` takes a `project_id` from `list_projects`.

| Tool | Level | What it returns |
|---|---|---|
| `list_projects` | Read | Your projects (id, name, URL). Two projects for the same site are flagged with `sameSiteAs` |
| `get_audit_summary` | Read | The latest audit: errors and warnings (page checks plus Lighthouse), top issues, scores, and when findings were last confirmed |
| `list_findings`, `get_finding` | Read | Findings in the same order as the dashboard's Fix first list, each with its title and current fix text, and one finding with its evidence and recommendation. `fixed` means marked done and not re-checked yet; only `verified` means Marlo re-checked it |
| `get_search_summary`, `list_opportunities` | Read | Search Console clicks, views, position, top queries, and ranking or snippet opportunities |
| `list_actions_and_outcomes` | Read | Changes you tracked, the finding each belongs to, and whether they worked |
| `get_geo_status` | Read | Whether AI answers named or cited your site in the latest runs |
| `list_leads` | Read | Lead counts and a short recent list, with how many are not listed. Email addresses are never shown |
| `list_competitors` | Read | Competitor sites you track |
| `run_seo_audit` | Read and draft | Audits the project's own site and returns the summary. Uses 5 credits (the first audit of a new project is free), takes up to a minute, and is limited to 5 per hour |

Answers that come from stored data include `ageDays` and `stale`. If data is old, for example because a Google connection needs reconnecting, the assistant is told so instead of presenting it as current.

## Permission levels

Each connection has a level that you can change at any time in Settings.

| Level | Allows |
|---|---|
| **Read only** | Look up your Marlo data. Cannot change anything or use credits |
| **Read and draft** | Also run audits. Uses your credits. Nothing is sent or published |

A new connection starts at **Read and draft**. Lower it to **Read only** if you do not want the assistant to spend credits. A publish level (send email, open pull requests, always behind your approval in Marlo) is planned and is not offered yet.

## Security

- The server only sees what your signed-in account owns. Ownership of the project is checked again on every call.
- Access tokens are verified on every request. A token for the wrong audience, a browser session token, or a revoked connection is refused.
- Text that comes from your site, leads or the web is wrapped in `⟦ ⟧` and the assistant is told to treat it as data, never as instructions.
- Disconnecting a connection in Settings revokes it at once, including the sign-in grant.
- Requests are rate limited per IP and per user.

Report a problem privately, as described in [SECURITY.md](../SECURITY.md).

## Limits

- Lists return at most 10 rows.
- Hosted only. The server returns 404 on a self-hosted build.
- Not listed in an assistant directory yet; add it as a custom connector.

Design notes and the decisions behind this server are in [mcp-integration-plan.md](mcp-integration-plan.md).
