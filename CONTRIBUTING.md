# Contributing to Falling Nikochan

Thank you for your interest in contributing!

## Issues

- There are no specific rules for creating issues. Feel free to create issues for questions, bug reports, or feature requests.
- Issues can be in Japanese or English.
- However, please note that we may not always respond positively to feature requests.
  - We can accept pull requests for issues tagged with priority-2 or 3. Issues without a priority tag are less likely to be accepted even if you create a pull request.
- The code may have few comments and a messy structure. Please feel free to ask any questions about the code.

## Pull Requests

- Always create pull requests to the main branch. (Although the maintainer may change the merge target branch to staging or other branches.)
- Enable "Allow edits by maintainers."
- There are no specific rules for branch names or commit messages.
- You don't need to fill in the CHANGELOG or bump version numbers; the maintainer will do that before or after the merge.

### Before Opening a PR

Please run the following checks:

1. **Format** — run Prettier on all code:
   ```sh
   pnpm run format
   ```

2. **Lint** — verify there are no type or lint errors (warnings are acceptable):
   ```sh
   pnpm run lint
   ```

3. **Test** — if you have changed `chart/` or backend code, and MongoDB is available:
   ```sh
   pnpm run test
   ```

## Development Setup, Project Structure

### Prerequisites

- [Node.js](https://nodejs.org/en/download) (>=23.6 required for `pnpm run test`)
- [pnpm](https://pnpm.io/installation) >=10
- [MongoDB](https://www.mongodb.com/docs/manual/installation/) running on `localhost:27017`
  - Required for running the backend and tests. Not required if you are only working on the frontend.
  - Falling Nikochan creates and uses a database named `nikochan`.
  - If Docker is available, you can start MongoDB easily with:
    ```sh
    docker run --rm -p 27017:27017 -d mongodb/mongodb-community-server:latest
    ```
    or equivalently:
    ```sh
    pnpm run mongo-docker
    ```

### Environment Variables

Create a `.env` file in the repository root with the following contents:

```sh
MONGODB_URI="mongodb://localhost:27017"
BACKEND_PREFIX="http://localhost:8787"
API_ENV="development"
API_NO_RATELIMIT="1"
```

Alternatively, if you are only working on the frontend, you can access all public charts with:
```sh
BACKEND_PREFIX="https://nikochan.utcode.net"
```

### Install Dependencies

```sh
pnpm install
```

**Adding External Libraries**

- When adding new dependencies, please install them at the individual package level (e.g., `pnpm add <package> --filter <package_dir>`) rather than at the workspace root, unless the dependency is truly used by all packages.
  - Don’t worry too much about which level to choose—maintainers may adjust this at review time if necessary.
  - If you’re not sure, just ask in your PR or choose whatever seems reasonable.

### Common Files (`chart/`)

The `chart/` directory contains chart data schemas and conversion logic shared between the frontend and backend.

The frontend does not import `.ts` files from `chart/` directly; it uses the compiled `.js` files.
After modifying files in `chart/`, run:
```sh
pnpm run t
```
To watch for changes and recompile automatically during development:
```sh
pnpm run cdev
```
The compiled files are also regenerated automatically when building the frontend or before running tests.

**Conventions**

- Valibot schemas are defined as **functions** (e.g., `export const FooSchema = () => v.object(...)`). This is intentional: lazy evaluation avoids circular reference errors.
- For frequently used data types, OpenAPI schemas are also defined simultaneously to simplify OpenAPI documentation and registered in docSchema.ts.
- Making changes to the chart data format (`chart/legacy/`) involves a complicated procedure. It is recommended that you do not touch it unless you have a thorough understanding of Falling Nikochan's internal structure.

  <details><summary>When bumping major version</summary>

  * Create new file in `chart/src/legacy/`
      * Parts of the schema that remain unchanged do not need to be duplicated; they can be imported from the previous version.
  * Update `chart/src/index.ts` so it can import the new file in `legacy/`.
  * Update type aliases, currentChartVer, convertToPlay, convertToLatest etc. in `chart/src/chart.ts`
  * In `route/src/api/chart.ts`,
      * Update the ChartEntry and ChartEntryCompressed type to support the new version.
      * Update chartToEntry function to support the last 2 versions.
      * Update entryToChart function to support the new version.
  * Update `route/src/api/chartFile.ts`, `newChartFile.ts` and `seqPreview.ts` to support the last 2 versions, including the OpenAPI documentation (describeRoute).
  * Fix any typecheck and lint errors.
      * Statements like `currentChartVer satisfies 15;` indicates that not only that statement but also the surrounding code needs to be updated when the version changes.
  * Release new version of `fn-commands` library

  </details>

### Frontend

Start the Next.js development server (hot-reload) at `http://localhost:3000/ja` or `/en`:

```sh
pnpm run ndev
```

`http://localhost:3000/` returns 404. Always access `/ja` or `/en`.

To build and export the static HTML (to frontend/out/):
```sh
pnpm run nbuild
```

**Convention**

- The `@/...` path alias resolves to `app/[locale]/`.
- Import extensions (none, `.js`, `.jsx`) are mixed in the codebase. All work fine; new code can use any style.
- Icons: use [icon-park](https://iconpark.oceanengine.com/official). Import as:
  ```ts
  import IconName from "@icon-park/react/lib/icons/IconName";
  ```
- CSS: [TailwindCSS](https://tailwindcss.com/).
  - Custom theme variables: `app/[locale]/globals.css`
  - This project uses custom breakpoints such as `main-wide:` instead of standard `md:` or `lg:`.
  - Custom utility classes: `styles/utilities.css`
  - When the same styles are repeated, extract them into a Tailwind component in a `styles/*.css` file. Custom component names start with `fn-`.
- import `clsx` from `"clsx/lite"`, not `"clsx"`.
- For HTTP requests, we use [wretch](https://elbywan.github.io/wretch/) library instead of plain fetch API. Use the wrapper method `fetchBackend()` or `fetchAsset()` defined in `@/common/fetch.ts`.
- The `/share/[cid]` page is special. It works by having the Hono backend rewrite the exported placeholder HTML at runtime. It does **not** work in the `pnpm run ndev` development environment.
  - Use `/{ja,en}/share/placeholder` for the placeholder page during development.
- `/play` page
  - In the FallingWindow component, it triggers a React re-render every frame by updating a state called `rerenderIndex` within the requestAnimationFrame.
  - Notes are drawn on the canvas. Canvas manipulation occurs during the FallingWindow re-render. The code that actually draws each note is managed by the DisplayNikochan class.
- `/edit` page
  - The state of the chart data being edited is managed by the `ChartEditing` class (under `chart/src/editing/`), and is not a typical React state management method.
  - `useEffect` will not execute automatically even if the dependency array is correctly specified; it needs to subscribe to the events of `ChartEditing` class.

### Localization (i18n)

- Language resources are in `i18n` directory.
- To add a new language, create a new directory with the language code and add all the translations in the corresponding files.

See also [next-intl Usage guide](https://next-intl.dev/docs/usage/messages)

### Backend

The backend is built with Hono and can run on multiple runtimes.
There are five backend entry points:
- `route/serve-local.ts` for Node.js (local development)
- `route/serve-bun-prod.ts` for Bun (production)
- `route/serve-cf.js` for Cloudflare Worker
- `api/index.js` for Vercel
- (`worker/entry.ts` executed by the Service Worker)

If you modify any of these, please update all of them.
When adding new API paths, you may also need to update the `rewrites` in `vercel.json`.

For local development, start the Node.js server at `http://localhost:8787`:
```sh
pnpm run ldev
```

**Seed the Database**

```sh
pnpm run seed
```

This inserts a sample chart at cid `102399` ("Get Started!").

**Conventions**

- `@hono/structured-logger` must be initialized in each entry point, and always use `c.var.logger` instead of `console`.
- When code branches depending on the deployment target, the Hono App creation is made into a function. (`const fooApp = async (config: ...) => new Hono(...)`)
- The error response must be in JSON format and be in the form of `{message: "predefined message"}`. The message must be one defined in `api` within `i18n/{ja,en}/error.js` or empty.
  - For unexpected errors, the global error handler (`src/error.ts`) formats the thrown error into JSON and returns it. Therefore, it is not necessary for each API handler to catch unexpected errors and return a 500 error response.
  - For the format when throwing errors based on ValiError or responses from external fetch, please refer to the comments in `onError` in `src/error.ts`.
- For APIs under /api, please write OpenAPI documentation like existing APIs.
- If the response returns `Cache-Control: max-age=...`, use Hono cache middleware them together.

### Service Worker

Add `http://localhost:8787` to `SW_ALLOWED_ORIGINS` in frontend/app/[locale]/common/pwaInstall.tsx

Build both the frontend and the service worker, then access via the backend:

```sh
pnpm run nbuild
pnpm run swbuild
```

or 

```sh
pnpm run allbuild
```

The service worker ([`worker/entry.ts`](worker/entry.ts), bundled into `/sw.js`) caches all static assets and pages (except `/api` and `/og`). It updates the cache whenever `/buildVer.json` changes.

### Native app with Tauri

- Files related to Tauri are located in `src-tauri/`, which is also a pnpm workspace.
- Since the Tauri CLI is installed only within `src-tauri`, you must either run commands via `pnpm exec tauri ...` from inside the `src-tauri` directory, or use `pnpm --filter tauri exec tauri ...` from the root directory.
- Icons used by Tauri are not committed to the repository and must be generated before building. You can generate the icons and perform the build by 
  ```bash
  pnpm run tbuild
  ```
  - During build, assets not used in tauri apps (ogTemplate and app-icon) are deleted from `frontend/public/assets/`. Do not commit these deletion to git (`git restore frontend/public/assets`).
- The development environment can be launched with
  ```bash
  pnpm run tdev
  ```
- The frontend shares the same codebase as the web version. 
  - Any Tauri plugins required by the frontend must be installed in the `frontend` workspace. Plugins added via the `tauri add` command are installed in `src-tauri` by default, so they must be moved to the frontend.
  - If platform-specific logic is needed, keep Tauri-specific code on the Rust side if possible. On the frontend, use `isTauri()` or `useTauriDetector()` (defined in `common/pwaInstall.tsx`) to determine the environment and invoke the appropriate commands.

## Versioning

* major version follows the Chart data format version.
* minor version is increased with `node ./versionBump.js minor` for each PR
    * Changes that do not so much affect app/ such as dependabot or update README.md or minor fixes are not counted.
* ChangeLogs are written in [i18n/[locale]/changelog.mdx](i18n/ja/changelog.mdx) for user-friendly explanation and in [CHANGELOG_dev.md](CHANGELOG_dev.md) for more detailed explanation. I may not update the information if the changes are minor.

## Deployment Notes (for maintainers)

<details>

### Building

- Build the frontend and service worker first.
- `pnpm run allbuild` will put them in frontend/out
- `pnpm dlx vercel build` will also build them, and in that case the output will be .vercel/output/static
- The Dockerfile expects them to already be built and located in .vercel/output/static.

### Environment Variables

| Variable | GitHub Action | Build time | Backend runtime | Description |
|---|---|---|---|---|
| `ANALYZE` | | optional | | Enables next/bundle-analyzer |
| `MONGODB_URI` | | | required | `mongodb://...` |
| `API_ENV` |  |  | DO NOT SET | if set to `development`, development-specific behaviors such as password bypass will be enabled |
| `API_NO_RATELIMIT` |  |  | DO NOT SET | |
| `API_NO_RESULT_VERIFY` |  |  | DO NOT SET | |
| `SECRET_SALT` |  |  | required | any string |
| `RESULT_SECRET_KEY` |  |  | required | HMAC SHA-256 key in base64url format. Generate with `pnpm exec tsx ./route/generateSecretKey.ts` |
| `VERCEL_PROTECTION_BYPASS_SECRET` |  |  | optional | needed only when deploy to vercel as preview |
| `API_CACHE_EDGE` |  |  | optional | `1` or unset, if set `s-maxage` is added to response cache-control |
| `ASSET_PREFIX` | vars.`PRODUCTION_ASSET_PREFIX`, `STAGING_ASSET_PREFIX` | optional | optional | `https://domain-of-your-assets` or unset, if you want to use different domain for assets |
| `BACKEND_PREFIX` |  | optional | optional | `https://domain-of-your-backend` or unset — (frontend) if you want to use different domain for API, (backend) if request origin differs from the actual one due to reverse proxy |
| `BACKEND_OG_PREFIX` |  |  | required on cloudflare worker | redirect OG image generation to another server because worker cannot handle that |
| `BACKEND_ALT_PREFIX` | vars.`PRODUCTION_BACKEND_ALT_PREFIX` | optional |  | fallback backend domain used when the primary backend returns 5xx |
| `NO_PREFETCH` | vars.`PRODUCTION_NO_PREFETCH`, `STAGING_NO_PREFETCH` | optional |  | `1` or unset, disables prefetches of Next.js (useful if you want to reduce number of requests when using vercel free tier etc.) |
| `FORM_URL` | vars.`FORM_URL` | required | | `https://docs.google.com/forms/d/e/xxxxxxxx/viewform` |
| `FORM_ID_FIELD` | vars.`FORM_ID_FIELD` | required | | parameter of pre-filled form link; `entry.xxxxxxxx` |
| `YOUTUBE_API_KEY` |  |  | required | API key for YouTube Data API v3 |
| `VERSION_SUFFIX` |  | optional |  | suffix appended to version; `+stg` on staging, `+#PR` on preview. In development `+dev` is automatically used if not set. |
| `TITLE_SUFFIX` |  | optional |  | suffix appended to app title, also used as sentry environment; `Staging` on staging, `Preview #PR` on preview. In development `Development` is automatically used if not set. |
| `SENTRY_DSN` | secrets.`SENTRY_DSN` | optional | optional | |
| `SENTRY_ORG`, `SENTRY_PROJECT`, `SENTRY_AUTH_TOKEN`, `SENTRY_URL` | secrets.`SENTRY_ORG`, `SENTRY_PROJECT`, `SENTRY_AUTH_TOKEN`, `SENTRY_URL` | optional | | |
| `SENTRY_TUNNEL` | secrets.`SENTRY_TUNNEL` | optional | | |
| `AXIOM_DATASET`, `AXIOM_TOKEN`, `AXIOM_EDGE` | | | required | used in `serve-bun-prod.ts` |
| `TWITTER_API_KEY`, `TWITTER_API_KEY_SECRET`, `TWITTER_ACCESS_TOKEN`, `TWITTER_ACCESS_TOKEN_SECRET`, `GEMINI_API_KEY`, `DISCORD_WEBHOOK_ID`, `DISCORD_WEBHOOK_TOKEN`, `DISCORD_ANNOUNCE_WEBHOOK_ID`, `DISCORD_ANNOUNCE_WEBHOOK_TOKEN` |  |   | optional | used by cronjob |
| | secrets.`ACTION_FAILURE_DISCORD_WEBHOOK` | | | Notifies when action fails |
| | secrets.`CF_ASSETS_ACCOUNT_ID`, `CF_ASSETS_API_TOKEN`, `CF_ASSETS_PROJECT_NAME` | | | cloudflare pages deploy |
| | secrets.`CF_ASSETS_ACCOUNT_ID`, `CF_WORKER_API_TOKEN` | | | cloudflare worker deploy |
| | secrets.`SELFHOST_HOST`, `SELFHOST_KEY`, `SELFHOST_USERNAME`, vars.`SELFHOST_PORT` | | | ssh server |
| | secrets.`VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`, `VERCEL_TOKEN` | | | vercel production and preview |
| | secrets.`VERCEL_ORG_ID`, `VERCEL_STAGING_PROJECT_ID`, `VERCEL_TOKEN` | | | vercel staging |

### GitHub Action

- Pushing to the main branch will deploy to the production environment.
  - However, if the commit message contains `[no_deploy]`, it will be skipped.
- Pushing to the staging branch will deploy to nikochan-staging.utcode.net.
  - This URL is accessible even to non-maintainers.
  - Adding the `staging` label to a PR will force-push the commits of that PR to the staging branch and deploy them. Do not add the `staging` label to more than one PR.
- Creating a PR will deploy a preview using Vercel.
  - Accessible from the URL in the vercel-deploy job log. Deployment protection may be in place, restricting access to non-maintainers.

### Docker

- To deploy with docker, see docker-compose.yml (uses bun)

### Vercel

- Run `pnpm config set node-linker hoisted --local` before installing dependencies (otherwise Vercel cannot resolve packages in workspaces).
- Then just deploy this repository (`pnpm dlx vercel build` and `pnpm dlx vercel deploy`).
- Set `NODEJS_HELPERS=0`. See [honojs/hono#1256](https://github.com/honojs/hono/issues/1256).
- Set `ENABLE_EXPERIMENTAL_COREPACK=1`. See [Vercel docs](https://vercel.com/docs/builds/configure-a-build#corepack).

### Cloudflare Worker

- To deploy on Cloudflare Worker, frontend and service worker must be built first and located in frontend/out/.
- Then deploy this repository (`wrangler deploy`)
- Access to MongoDB from a Cloudflare Worker is unstable for some reason, so currently API requests with a hostname that exactly matches `nikochan.utcode.net` are passed to the origin server before being processed by the Worker.

### Reverse Proxy

- Falling Nikochan uses the **rightmost** value of `x-forwarded-for` for rate limiting. Avoid adding the IP address to `x-forwarded-for` multiple times when going through two or more proxy servers.

</details>
