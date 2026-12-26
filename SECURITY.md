# Security policy

## Reporting a vulnerability

Please report security issues **privately**.

Use GitHub private vulnerability reporting: on [github.com/Kumar2421/marlo-self-hosted-ai-cmo](https://github.com/Kumar2421/marlo-self-hosted-ai-cmo), go to **Security → Report a vulnerability** (or open [the report form](https://github.com/Kumar2421/marlo-self-hosted-ai-cmo/security/advisories/new) directly). If that option is not available to you, open a GitHub issue that asks for a private channel, **without any details** of the issue.

Include the affected URL or route, steps to reproduce, the impact you observed, and the commit or deployment you tested. Please don't access other users' data, degrade the hosted service, or run automated scanners against `app.marlo.mlforge.in`. Test against your own self-hosted instance when you can.

## What to expect

We aim to acknowledge a report within 3 working days and to tell you what we plan to do within 10. Fixes for confirmed issues ship on `main` first, then in the next release. We will credit you in the release notes unless you prefer not to be named.

## Supported versions

Security fixes land on `main`, on the hosted app at `app.marlo.mlforge.in`, and in the **latest [release](https://github.com/Kumar2421/marlo-self-hosted-ai-cmo/releases)**. Older releases are not patched; upgrade to the latest one.

## Scope

Both the hosted platform build (Supabase mode) and the self-host build are in scope. Self-host SQLite mode has **no authentication by design** (see [docs/self-hosting.md](docs/self-hosting.md#keep-it-private)), so "an unauthenticated user can use a self-hosted SQLite instance" is expected behavior, not a vulnerability.

For the protections in place, see [docs/security.md](docs/security.md).
