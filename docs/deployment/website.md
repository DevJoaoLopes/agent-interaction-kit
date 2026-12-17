# Website deployment

## Local development and testing

Use Node 24 and pnpm 10.26.1. From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm dev:web
```

`pnpm build:web` builds the core first, validates the website examples against it, then generates `apps/website/dist`. The browser never receives the Node CLI or Ajv.

Run the test suite locally:

```sh
pnpm test:docs    # Validates doc snippets, manifest schemas, and consumer installation
pnpm test:web     # Runs Playwright browser and accessibility checks on built site
pnpm test:deploy  # Checks Pages workflow boundaries and promotion policy
```

For a credential-free Pages simulation, run `pnpm build:web` and then:

```sh
node scripts/deploy/pages.mjs assets apps/website/dist
npx wrangler@4.174.0 pages dev apps/website/dist --ip 127.0.0.1 --port 8788
# In a second terminal:
SITE_TEST_URL=http://127.0.0.1:8788 pnpm test:web
```

The core remains independently buildable on Node 22.12.

## GitHub Actions and Cloudflare Pages

The `toolseam` Pages project uses Direct Upload. There is no Git integration, Pages build, or Pages Function. [Maintainer setup and cutover](../operations/website.md) lists the required Cloudflare and GitHub settings.

### PR previews

CI builds PRs without a deployment environment or deploy credentials. For a same-repository PR targeting `main`, it saves the static output (`apps/website/dist/`) after website tests pass (once `CLOUDFLARE_ACCOUNT_ID` is configured). When the full CI Matrix succeeds, `deploy-website.yml` runs from trusted `main` in the `cloudflare-pages` environment, checks for the artifact (skipping cleanly if absent), downloads it outside the checkout, verifies static-only files and a clean working directory, and uploads to `--project-name=toolseam --branch=pr-<number>` without touching `main`. It publishes the preview URL and branch alias in the job summary. Fork PRs run normal CI without preview upload or secret access.

### Production promotion

`website-main.yml` calls the reusable workflow only after successful CI on a website-only `main` push and resolution of a verified `publication.json`. `release.yml` calls it after verified package publication. Maintainers can also dispatch it from `main` with an explicit SHA and verified publication details.

1. `deploy-website.yml` runs on `main` in the `cloudflare-pages` environment with `contents: read` and the shared `toolseam-site-production` concurrency lock. It requires both `CLOUDFLARE_ACCOUNT_ID` and `SITE_URL` to be configured (skipping cleanly before setup).
2. It validates `site-sha`, `release-tag`, `package-version`, and `reason` (`release`, `website`, or `recovery`), verifies candidate ancestry on `origin/main`, checks out the exact SHA and runs lint, unused dependency analysis, typechecking and tests.
3. It builds the production bundle once in Actions, verifies the `toolseam` Direct Upload project and attached `SITE_URL` domain, and uploads the bundle to the non-production `site-candidate` branch. `verify-published.mjs` and Playwright verify that deployment's HTTPS URL against the expected npm version and site SHA.
4. It rechecks SemVer and Git ancestry against live `/version.json` immediately before promotion. Deliberate `recovery` can bypass that freshness check; it still requires a `main` ancestor and successful candidate verification.
5. It uploads the same static files to the production branch `main`, then checks the configured public origin: `/version.json`, `/`, `/docs/`, `/examples/provider.json`, `/examples/consumer.json`, `/robots.txt`, and `/sitemap.xml`.

Production takes its canonical origin from `SITE_URL` and requires verified release/source metadata through `PUBLIC_DEPLOY_ENV=production`. PR previews and default local builds omit the origin and production marker; they emit `noindex` and disallow crawling.

## Scheduled health monitoring (`docs-health.yml`)

The continuous health of the published documentation and live website is monitored by `.github/workflows/docs-health.yml`:

- **Triggers**:
  - Scheduled: Weekly on Mondays at 09:00 UTC (`cron: '0 9 * * 1'`).
  - Manual: `workflow_dispatch` for on-demand verification.
- **Security**: Strictly read-only permissions (`contents: read`).
- **Health Verification**:
  1. Queries live `/version.json` at the configured production `SITE_URL`.
  2. Parses published `version` and `siteSha`.
  3. Executes `node scripts/docs/verify-published.mjs "$TARGET_URL" --expected-version "$VERSION" --expected-site-sha "$SHA"`, which downloads the public example manifests and runs consumer onboarding commands in an isolated environment against the live published npm package.
  4. Executes Playwright browser tests against the live site (`SITE_TEST_URL="$TARGET_URL" pnpm test:web`).
  5. Any failure exits non-zero, triggering standard GitHub notification mechanisms to maintainers without cluttering the issue tracker.

## Packaging

Build with `pnpm build:core`, then `pnpm --filter @toolseam/core pack --pack-destination <directory>`. Inspect the tarball before release: no website, fixtures, or tests are included. Only `@toolseam/core` is published to npm.
