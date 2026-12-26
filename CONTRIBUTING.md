# Contributing to Marlo

Thanks for helping. Issues and pull requests are welcome, from a one-line typo fix to a new feature.

By taking part you agree to the [Code of Conduct](CODE_OF_CONDUCT.md). To report a security problem, do **not** open an issue; follow [SECURITY.md](SECURITY.md).

## The one rule for features

**Use real data, or say plainly that it is not available. Never show a plausible-looking fake.**

A feature that shows numbers, scores or "verified" labels must say where they came from. If you add a screen, build its empty, loading and error states too. A finding is only "verified" when evidence says so (a later audit, a re-check, a real run), never because someone clicked a button.

## Set up

You need **Node.js 24.12 or newer** and git.

```bash
git clone https://github.com/Kumar2421/marlo-self-hosted-ai-cmo.git
cd marlo-self-hosted-ai-cmo
npm install
echo "NEXT_PUBLIC_SELF_HOST=true" > .env.local
npm run dev
```

Open <http://localhost:3000/dashboard>. Self-host mode uses a local SQLite file and needs no other services. For the hosted (Supabase) build, see [docs/hosted-setup.md](docs/hosted-setup.md). Every environment variable is listed in [docs/environment.md](docs/environment.md).

Next.js here is a recent major version with changes from older releases. Read the guide in `node_modules/next/dist/docs/` before writing Next-specific code, and see [AGENTS.md](AGENTS.md).

## Check your change

```bash
npm test          # unit tests (node:test, tests/*.test.mts)
npm run lint      # ESLint
npm run build     # production build, also type-checks
npm run e2e       # Playwright; run `npx playwright install chromium` once first
```

- **Write the test first** for a bug fix: show it fails, then make it pass.
- The unit tests are plain `node:test` files in `tests/`. Domain code in `lib/domain/` is pure and takes its I/O through ports, so most rules are tested with fakes and no database.
- **CI** ([`ci.yml`](.github/workflows/ci.yml)) lints the files you changed, runs `npm test` (and fails if no tests ran), and runs a production build.
- **The end-to-end suite is not part of CI.** If you change the UI, run `npm run e2e` on your branch and on `main`, and compare the failing tests. A few specs fail on `main` today; a change must not add to them. Say what you compared in the pull request.

## Pull requests

- **Target `main`.** The `pr-base-guard` check fails a PR whose base is another branch, unless the PR body says `intentional-base`.
- **Keep it small.** One PR solves one problem end to end. Avoid broad refactors and abstractions that have no user yet.
- **Touch only what the change needs.** Do not reformat or "improve" nearby code. Mention unrelated problems you notice instead of fixing them in the same PR.
- **Match the code around you.** Domain logic stays free of Next.js and React imports; routes stay thin.
- **Show UI changes.** Add a screenshot (desktop and a 360 px phone width) to the PR.
- **Never commit secrets.** Use `.env.local` (git-ignored) and check `git diff` before you push.
- See [docs/acceptance-gates.md](docs/acceptance-gates.md) for the definition of done.

Commit messages follow `type(scope): summary`, for example `fix(leads): …`, `feat(mcp): …`, `docs: …`, `chore(deps): …`. Explain **why** in the body when it is not obvious.

## Finding something to work on

Look for issues labelled `good first issue` or `help wanted`. If you want to build something larger, open an issue first so we can agree on the shape before you spend time on it. [docs/product-direction.md](docs/product-direction.md) explains what Marlo is and is not trying to be.

## License

By contributing you agree that your work is licensed under the [GNU Affero General Public License v3.0](LICENSE), the same as the project.
