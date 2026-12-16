# Accounts and bot identity inventory

This document defines the registry accounts, bot identity, environments, configuration variables, and secrets required to operate and automate releases and deployments for Toolseam.

## Zero secrets policy

- **No secrets in git**: Under no circumstances may private keys, API tokens, passwords, or credentials be committed to the repository, added to issue templates, included in chat conversations, or stored in artifacts.
- **Direct injection**: All secrets are stored exclusively in GitHub Secrets (at repository or environment level) and injected into GitHub Actions workflows via the `secrets` context.
- **Fork isolation**: PRs from forks do not have access to repository or environment secrets. CI workflows for PRs operate in read-only mode with minimum required permissions.
- **Auditing**: If a secret or private key is ever exposed or suspected to be compromised, it must be revoked immediately at the provider and rotated.

---

## Registries and accounts inventory

| Provider | Resource / Account | Target Identifier | Access Model | Purpose |
| --- | --- | --- | --- | --- |
| **npm** | Scope / Organization | `@toolseam` | Maintainer account + GitHub OIDC | Publishes `@toolseam/core` and `@toolseam/mastra`. Root and website workspaces remain private. |
| **GitHub** | Repository | `DevJoaoLopes/toolseam` | Repository Admin (`DevJoaoLopes`) | Source repository, CI/CD runners, rulesets, and environments. |
| **GitHub** | GitHub App (Bot) | `Toolseam Release Bot` | Installed on repository only | Automates `release-please` PRs, releases, changelog generation, and tag creation. |
| **Vercel** | Project / Team | `toolseam` | Maintainer account + Vercel Token | Hosts documentation and website (`apps/website`) with preview and production deploys. |

### Verify current account status

- **npm**: Check account access and both package names before bootstrap. A public registry `404` only establishes that the resource was not publicly visible. Confirm scope ownership or availability with the signed-in maintainer account.
- **GitHub App**: Check for the App and its installation on `DevJoaoLopes/toolseam` before creating a new one. Use `gh variable list --repo DevJoaoLopes/toolseam` and `gh secret list --repo DevJoaoLopes/toolseam` to verify that the expected names are present.
- **Vercel**: Check for the `toolseam` project, its Git connection, and the assigned production hostname in the authenticated dashboard.

---

## Configuration variables and secrets inventory

The following exact configuration variables and secrets inventory governs automated releases and deployments:

```text
RELEASE_APP_ID: repository Actions variable
RELEASE_APP_PRIVATE_KEY: repository Actions secret
NPM_PUBLISH_ENABLED: repository Actions variable, initially false
VERCEL_ORG_ID: repository Actions variable
VERCEL_PROJECT_ID: repository Actions variable
VERCEL_TOKEN: secret in environment vercel-production
SITE_URL: repository Actions variable after hostname assignment
NPM_TOKEN: not required for recurring publication
```

### Detailed inventory

| Name | Type | Scope | Setup | Description & Usage |
| --- | --- | --- | --- | --- |
| `RELEASE_APP_ID` | Actions Variable | Repository | After installing the App and storing its key | Numeric App ID of `Toolseam Release Bot`. Used by Actions to generate short-lived installation tokens for `release-please`. |
| `RELEASE_APP_PRIVATE_KEY` | Actions Secret | Repository | After installing the App | PEM private key of `Toolseam Release Bot`. Store directly in GitHub Secrets. |
| `NPM_PUBLISH_ENABLED` | Actions Variable | Repository | Set to `false` before bootstrap | Guards automated npm publishing. Enable during reconciliation after both initial packages have been published and verified. |
| `VERCEL_ORG_ID` | Actions Variable | Repository | After confirming the Vercel project | Vercel team/account ID, found in Vercel project settings. Required by Vercel CLI deployments. |
| `VERCEL_PROJECT_ID` | Actions Variable | Repository | After confirming the Vercel project | Vercel project ID for `toolseam`. Required by Vercel CLI deployments. |
| `VERCEL_TOKEN` | Actions Secret | Environment (`vercel-production`) | After confirming the Vercel project | Access token created in Vercel account settings with deploy scope. Isolated in `vercel-production`. |
| `SITE_URL` | Actions Variable | Repository | After confirming the hostname | Canonical HTTPS production origin (e.g., `https://toolseam.vercel.app`). |
| `NPM_TOKEN` | *None* | *None* | Not required | **Not required for recurring publication**. Recurring publishes use GitHub OIDC Trusted Publishing (`id-token: write`). |

---

## Roles, responsibilities, and settings links

### Settings quick links

- **GitHub Repository Settings**: [`https://github.com/DevJoaoLopes/toolseam/settings`](https://github.com/DevJoaoLopes/toolseam/settings)
- **Repository Actions Variables**: [`https://github.com/DevJoaoLopes/toolseam/settings/variables/actions`](https://github.com/DevJoaoLopes/toolseam/settings/variables/actions)
- **Repository Actions Secrets**: [`https://github.com/DevJoaoLopes/toolseam/settings/secrets/actions`](https://github.com/DevJoaoLopes/toolseam/settings/secrets/actions)
- **Repository Environments**: [`https://github.com/DevJoaoLopes/toolseam/settings/environments`](https://github.com/DevJoaoLopes/toolseam/settings/environments)
- **GitHub Developer Settings (Create App)**: [`https://github.com/settings/apps/new`](https://github.com/settings/apps/new)
- **GitHub App Installations**: [`https://github.com/DevJoaoLopes/toolseam/settings/installations`](https://github.com/DevJoaoLopes/toolseam/settings/installations)
- **npm Organization / Scope**: [`https://www.npmjs.com/org/create`](https://www.npmjs.com/org/create)
- **Vercel Dashboard**: [`https://vercel.com/dashboard`](https://vercel.com/dashboard)

### Roles and responsibilities

- **Maintainer (`DevJoaoLopes`)**:
  - Full administrative ownership of the GitHub repository, npm organization, and Vercel project.
  - Generates initial bootstrap publication (`1.0.0-beta.1`) via authenticated maintainer session.
  - Enters credentials and secrets into GitHub settings.
  - Reviews and merges PRs (including bot release PRs); triggers production promotions.
- **Bot Identity (`Toolseam Release Bot`)**:
  - GitHub App scoped specifically to automate releases.
  - Generates and updates Release PRs with version bumps and changelogs (`release-please`).
  - Creates Git tags (`v*`) and GitHub Releases upon merge of a release PR.
  - Operates under strict least-privilege: cannot bypass branch rules, cannot modify workflows, cannot administer repository.
- **Automated CI/CD Workflows**:
  - Validates PRs (commitlint, build, unit tests, end-to-end tests, bundle smoke).
  - Publishes `@toolseam/core` and `@toolseam/mastra` to npm via OIDC Trusted Publishing upon release tag.
  - Deploys website to Vercel upon release or documentation changes to `main`.

---

## Environments and branch policies

The repository defines two GitHub deployment environments with restricted deployment branch policies:

### 1. `npm` Environment

- **Environment Name**: `npm`
- **Environment ID**: `21815059773`
- **Settings Link**: [`https://github.com/DevJoaoLopes/toolseam/settings/environments/21815059773/edit`](https://github.com/DevJoaoLopes/toolseam/settings/environments/21815059773/edit)
- **Deployment Branch Policy**: Restricted to `main` (`refs/heads/main`).
- **Required Reviewers**: None (designed for a solo maintainer; no blocking second approver).
- **Function**: Serves as the security identity boundary for npm OIDC Trusted Publishing. Workflows requesting `id-token: write` reference this environment.
- **Execution Rules**: Manual publish workflows must be dispatched on `main` and validate tags in code. HEAD arbitrary commits cannot trigger publish.

### 2. `vercel-production` Environment

- **Environment Name**: `vercel-production`
- **Environment ID**: `21815061149`
- **Settings Link**: [`https://github.com/DevJoaoLopes/toolseam/settings/environments/21815061149/edit`](https://github.com/DevJoaoLopes/toolseam/settings/environments/21815061149/edit)
- **Deployment Branch Policy**: Restricted to `main` (`refs/heads/main`).
- **Required Reviewers**: None.
- **Secrets Hosted**: `VERCEL_TOKEN` (production deployment credential).
- **Function**: Isolates the production deployment token from preview builds, branch workflows, and PRs.
- **Execution Rules**: Only production promotions on `main` following verified package smoke tests can access this environment.

---

## Step-by-step checklist for maintainer setup

### Step 1: npm scope and package access

1. Confirm the signed-in account has publish access to `@toolseam`:
   ```bash
   npm whoami --registry=https://registry.npmjs.org
   ```
   Sign in with `npm login --registry=https://registry.npmjs.org` if needed and confirm that the maintainer account has 2FA enabled.
2. Check the scope and both package names:
   ```bash
   npm org ls toolseam --json
   npm view @toolseam/core versions dist-tags --json --registry=https://registry.npmjs.org
   npm view @toolseam/mastra versions dist-tags --json --registry=https://registry.npmjs.org
   ```
   If the scope is available, the maintainer can create the organization `toolseam` at [npm Organizations](https://www.npmjs.com/org/create). Resolve any scope or package ownership conflict with the maintainer before attempting publication.
3. Complete GitHub App setup in Step 2 before starting the [first release procedure](./releases.md#2-maintainer-bootstrap-guide-first-release-100-beta1). That procedure covers both initial publishes, both Trusted Publishers, and reconciliation.

### Step 2: GitHub App creation (`Toolseam Release Bot`)

For initial setup, set `NPM_PUBLISH_ENABLED=false` as shown in the [release prerequisites](./releases.md#phase-1-prerequisites-and-configuration) before setting `RELEASE_APP_ID`.

1. **Navigate to App creation**:
   Open [`https://github.com/settings/apps/new`](https://github.com/settings/apps/new).
2. **Fill basic information**:
   - **GitHub App name**: `Toolseam Release Bot` (if taken, use `toolseam-release-bot-oss`).
   - **Homepage URL**: `https://github.com/DevJoaoLopes/toolseam`
   - **Webhook**: Uncheck **Active** (no webhook needed for release-please).
3. **Set permissions (Least Privilege)**:
   - **Repository permissions**:
     - `Contents`: **Read and write** (to create tags, commit version bumps, and generate releases)
     - `Pull requests`: **Read and write** (to open and update release-please PRs)
     - `Issues`: **Read and write** (to label, link, and close release issues)
     - `Metadata`: **Read-only** (mandatory / implicit)
   - **All other permissions**: Set to **No access**.
   - *Crucial*: Do **not** grant `Administration`, `Secrets`, `Workflows` (write), or any bypass of rulesets/branch protection.
4. **Select installation target**:
   - Under "Where can this GitHub App be installed?", choose **Only on this account**.
5. **Create App and generate private key**:
   - Click **Create GitHub App**.
   - Note the **App ID** displayed on the general page.
   - Scroll down to **Private keys** and click **Generate a private key**.
   - A `.pem` file will be downloaded to your local machine.
6. **Install App on repository**:
   - In the left sidebar of the App settings, click **Install App**.
   - Choose your account (`DevJoaoLopes`).
   - Select **Only select repositories** -> choose `DevJoaoLopes/toolseam`.
   - Click **Install**.
7. **Register credentials in GitHub Actions**:
   - Set the private key secret before enabling the App by setting its ID:
     ```bash
     gh secret set RELEASE_APP_PRIVATE_KEY --repo DevJoaoLopes/toolseam < /path/to/private-key.pem
     gh variable set RELEASE_APP_ID --body "<APP_ID>" --repo DevJoaoLopes/toolseam
     ```
   - Securely delete or archive the local `.pem` file. Never commit it to git.

### Step 3: Vercel project registration and configuration

Complete these settings before first-release reconciliation if it will promote the documentation site.

1. **Import repository into Vercel**:
   - Log into Vercel dashboard at [`https://vercel.com/dashboard`](https://vercel.com/dashboard).
   - Verify an existing `toolseam` project is linked to `DevJoaoLopes/toolseam`, or import that repository into a new project.
2. **Configure project settings**:
   - **Project Name**: `toolseam`
   - **Framework Preset**: `Astro`
   - **Root Directory**: `apps/website`, with **Include files outside Root Directory** enabled for the pnpm workspace
   - **Node.js Version**: `24.x`
   - **Install Command**: `pnpm install --frozen-lockfile`
   - **Build Command**: `pnpm build` (website build script, which builds core first)
   - **Output Directory**: `dist`
   - **Production Branch**: `main`
3. **Verify hostname attribution**:
   - Confirm in Vercel dashboard / authenticated API that the target hostname `toolseam.vercel.app` is assigned.
   - *Note: A 404 response on the web does not prove hostname availability. Availability must be confirmed via the authenticated Vercel dashboard.*
   - If the project name or hostname is unavailable, ask the maintainer for an alternative name before proceeding. Do not purchase custom domains.
4. **Collect identifiers and generate token**:
   - In Project Settings -> General, record **Project ID** and **Team ID** / **Organization ID**.
   - In Account Settings -> Tokens, generate a personal/team access token named `toolseam-vercel-deploy`.
5. **Configure GitHub Actions variables and secret**:
   ```bash
   gh variable set VERCEL_ORG_ID --body "<VERCEL_ORG_ID>" --repo DevJoaoLopes/toolseam
   gh variable set VERCEL_PROJECT_ID --body "<VERCEL_PROJECT_ID>" --repo DevJoaoLopes/toolseam
   gh variable set SITE_URL --body "https://toolseam.vercel.app" --repo DevJoaoLopes/toolseam
   # Note: gh secret set will prompt interactively for the secret value in the terminal to avoid leaking it in shell history:
   gh secret set VERCEL_TOKEN --env vercel-production --repo DevJoaoLopes/toolseam
   ```
6. **Preview vs Production setup**:
   - Previews are automatically built by the Vercel Git integration on PR branches (without production secrets).
   - Confirm `apps/website/vercel.json` disables automatic Git deployment of `main`. GitHub Actions promotes production after package verification.
   - Confirm project deployment protection allows the workflow's HTTP and Playwright checks to reach the candidate URL. The workflow requests that URL without an authentication header.
