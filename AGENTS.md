# AGENTS.md

This file is a working guide for coding agents operating in this repository.
It is intentionally more implementation-focused than `README.md`.

## Project Summary

Prototype Manage Tool is a self-hosted platform for publishing static frontend prototypes by product and version.

The application now uses Auth.js email/password authentication.
All admin, preview, product, version, and build-job data is user-owned and isolated by account.

There are four primary user-facing surfaces:

- `/preview`: browse published prototypes and switch product/version
- `/[locale]/s/[token]` (entry URL `/s/[token]`): public capability-link full-screen prototype viewer with DOM-node selection and persistent annotations (no login required)
- `/admin`: create products, upload source archives, monitor build jobs, publish versions, set defaults, take versions offline, delete products or versions
- `/system`: admin-only system management surface for user listing, profile updates, password resets (excluding env-managed admin), MCP key management, scoped prototype management, and audit logs

There is also a remote MCP surface:

- `POST /api/mcp`: exposes published source snapshots so an agent can inspect source code directly

## Stack

- Next.js App Router
- React 19
- next-intl
- TypeScript
- Prisma 7 with SQLite via `@prisma/adapter-better-sqlite3`
- Filesystem-backed storage under `data/`
- Vitest for tests

## Core Runtime Model

The system has three persistent layers:

1. Prisma metadata in SQLite
2. Published prototype files in `data/prototypes/<userId>/<productKey>/<version>/`
3. Published source snapshots in `data/source-snapshots/<userId>/<productKey>/<version>/`

Prisma metadata now also includes source-index lifecycle state and persisted source-index artifacts for published snapshots.

Uploads are processed as build jobs. A successful job produces:

- a published static prototype
- an archived source upload path on the job record
- a source snapshot copied from the resolved project root

The application currently initializes schema with `pnpm db:push`, not a checked-in migration workflow.
Do not assume `prisma/migrations/` is part of the committed source of truth.
Prisma CLI datasource resolution now also depends on `prisma.config.ts`, and runtime database access is configured in `lib/prisma.ts`.

## Important Directories

- [app](/D:/Work/prototype-manage-tool/app): Next.js routes and pages
- [app/[locale]](/D:/Work/prototype-manage-tool/app/[locale]): locale-aware route segment for `zh` and `en`
- [components](/D:/Work/prototype-manage-tool/components): admin and preview UI
- [i18n](/D:/Work/prototype-manage-tool/i18n): next-intl routing, navigation, and request config
- [messages](/D:/Work/prototype-manage-tool/messages): translation catalogs
- [components/ui](/D:/Work/prototype-manage-tool/components/ui): shadcn/ui primitives bound to semantic theme tokens
- [components/patterns](/D:/Work/prototype-manage-tool/components/patterns): standardized workspace page skeletons (`PageShell`, `PageHeader`, `FilterToolbar`, `SearchInput`, `DataTableCard`, `DataTableFrame`, `DataTableStatusRow`, `DataTableErrorState`, `DataTablePagination`)
- [DESIGN.md](/D:/Work/prototype-manage-tool/DESIGN.md): single source of truth for visual tokens, Vercel/Geist hairline aesthetics, page layout templates, and UI Do's and Don'ts
- [components/admin/hooks](/D:/Work/prototype-manage-tool/components/admin/hooks): admin-only data loading and build-log coordination hooks
- [components/admin/panels](/D:/Work/prototype-manage-tool/components/admin/panels): admin list and version-management presentation blocks
- [components/admin/dialogs](/D:/Work/prototype-manage-tool/components/admin/dialogs): admin modal and drawer surfaces
- [components/admin/forms](/D:/Work/prototype-manage-tool/components/admin/forms): admin form fields and zod/react-hook-form schemas
- [lib/domain](/D:/Work/prototype-manage-tool/lib/domain): business rules and validation helpers
- [lib/server](/D:/Work/prototype-manage-tool/lib/server): build, upload, manifest, MCP, snapshot, and filesystem services
- [lib/ui](/D:/Work/prototype-manage-tool/lib/ui): client-side view helpers, navigation, and lightweight API utilities
- [prisma/schema.prisma](/D:/Work/prototype-manage-tool/prisma/schema.prisma): database schema
- [prisma.config.ts](/D:/Work/prototype-manage-tool/prisma.config.ts): Prisma 7 CLI datasource configuration
- [pnpm-workspace.yaml](/D:/Work/prototype-manage-tool/pnpm-workspace.yaml): pnpm workspace settings, including approved native build scripts
- [scripts](/D:/Work/prototype-manage-tool/scripts): seed and release-support scripts
- [tests](/D:/Work/prototype-manage-tool/tests): tests grouped by domain such as `admin/`, `preview/`, `build-jobs/`, `routes/`, and `upload/`
- [data](/D:/Work/prototype-manage-tool/data): local runtime data, not source code

## High-Value Entry Points

When investigating behavior, start here:

- `instrumentation.ts`
  Bootstraps the optional env-managed admin account, recovers interrupted `queued`/`running` build jobs and stuck `indexing` source snapshots, registers `SIGTERM`/`SIGINT` child-process cleanup hooks, and starts the process-level source-index backfill loop for published snapshots on Node.js server boot.
- [proxy.ts](/D:/Work/prototype-manage-tool/proxy.ts)
  Owns locale negotiation and route matching for internationalized pages.
- [i18n/routing.ts](/D:/Work/prototype-manage-tool/i18n/routing.ts)
  Defines supported locales, default locale, and prefix strategy.
- [i18n/request.ts](/D:/Work/prototype-manage-tool/i18n/request.ts)
  Loads locale messages for the current request.
- [app/[locale]/layout.tsx](/D:/Work/prototype-manage-tool/app/[locale]/layout.tsx)
  Validates locale params and binds request locale for nested pages.
- [lib/prisma.ts](/D:/Work/prototype-manage-tool/lib/prisma.ts)
  Owns Prisma client initialization, SQLite adapter wiring, and runtime database-path normalization.
- [lib/server/build-job-service.ts](/D:/Work/prototype-manage-tool/lib/server/build-job-service.ts)
  Handles upload ingestion, extraction, dependency install, build, output validation, publishing, and source snapshot creation.
- [lib/server/upload-service.ts](/D:/Work/prototype-manage-tool/lib/server/upload-service.ts)
  Orchestrates product/version mutations, default/offline transitions, deletion, and archive downloadability.
- [lib/server/source-snapshot-service.ts](/D:/Work/prototype-manage-tool/lib/server/source-snapshot-service.ts)
  Owns snapshot persistence and the MCP-facing read/search APIs.
- [lib/server/source-index-service.ts](/D:/Work/prototype-manage-tool/lib/server/source-index-service.ts)
  Owns persisted source-index queries for codebase summary, component/type lookup, and context search.
- [lib/server/prototype-mcp-server.ts](/D:/Work/prototype-manage-tool/lib/server/prototype-mcp-server.ts)
  Registers MCP tools.
- [app/api/mcp/route.ts](/D:/Work/prototype-manage-tool/app/api/mcp/route.ts)
  HTTP MCP endpoint.
- [app/api/versions/upload/route.ts](/D:/Work/prototype-manage-tool/app/api/versions/upload/route.ts)
  Upload entry route.
- [app/api/manifest/route.ts](/D:/Work/prototype-manage-tool/app/api/manifest/route.ts)
  Preview manifest endpoint.
- [components/admin-dashboard.tsx](/D:/Work/prototype-manage-tool/components/admin-dashboard.tsx)
  Main admin client surface and orchestration entry.
- [components/admin/hooks/use-product-detail.ts](/D:/Work/prototype-manage-tool/components/admin/hooks/use-product-detail.ts)
  Loads product detail and build jobs, tracks active job selection, and refreshes product state.
- [components/admin/hooks/use-build-job-log.ts](/D:/Work/prototype-manage-tool/components/admin/hooks/use-build-job-log.ts)
  Owns active/history build log fetching and stream subscriptions.
- [components/admin/panels/version-management-panel.tsx](/D:/Work/prototype-manage-tool/components/admin/panels/version-management-panel.tsx)
  Wraps the version table, pagination, and upload trigger in the admin detail page.
- [components/preview/preview-product-list.tsx](/D:/Work/prototype-manage-tool/components/preview/preview-product-list.tsx)
  Main preview client surface.
- [components/preview/preview-product-card.tsx](/D:/Work/prototype-manage-tool/components/preview/preview-product-card.tsx)
  Owns per-product version selection and preview/share actions.
- [components/preview/preview-viewer-dialog.tsx](/D:/Work/prototype-manage-tool/components/preview/preview-viewer-dialog.tsx)
  Owns the fullscreen preview dialog and device viewport switching.

## Data Model

See [prisma/schema.prisma](/D:/Work/prototype-manage-tool/prisma/schema.prisma).
Prisma CLI datasource configuration lives in [prisma.config.ts](/D:/Work/prototype-manage-tool/prisma.config.ts).

Main models:

- `User`: Auth.js account owner for all application data, including `role` (`user` | `admin`)
- `AdminAuditLog`: audit trail of admin mutations across user accounts, MCP keys, and scoped prototypes
- `Product`: stable product identity keyed by `key`
- `ProductVersion`: version metadata, publish status, default flag, storage location, preview entry URL (`/s/<token>`), and `annotationSeq` counter for per-version `#N` annotation numbering
- `PrototypeShare`: fixed capability share token per published `ProductVersion` (invalidated when version is taken offline or deleted; table retains `allowComments`, `revokedAt`, and `expiresAt` columns)
- `PrototypeAnnotation`: persistent DOM-anchored annotation on a `ProductVersion` (`kind`: `comment` | `owner_note`, `status`: `open` | `resolved`, dual auth/guest identity with hashed `guestTokenHash`, composite `anchorJson`)
- `PrototypeAnnotationReply`: threaded replies attached to a `PrototypeAnnotation` (cascades on annotation/version deletion)
- `SourceSnapshot`: persisted source tree for a published version
- `SourceIndexArtifact`: persisted code-understanding artifact derived from a ready source snapshot
- `UploadRecord`: build-job state, logs, archive path, workspace path, published path
- `McpApiKey`: per-user MCP credential with expiration and encrypted token storage

Important status assumptions:

- only `published` versions should appear in preview and MCP source browsing
- a source snapshot is MCP-visible only when its status is `ready`
- higher-level MCP index tools may return `pending`, `indexing`, or `failed` until the async source index becomes `ready`
- default version must always point to a published version when one exists

## Upload and Publish Flow

Source of truth:
- [lib/server/build-job-service.ts](/D:/Work/prototype-manage-tool/lib/server/build-job-service.ts)
- [lib/server/fs-utils.ts](/D:/Work/prototype-manage-tool/lib/server/fs-utils.ts)
- [lib/domain/build-job.ts](/D:/Work/prototype-manage-tool/lib/domain/build-job.ts)

Flow:

1. User uploads a `.zip` archive from admin.
2. Upload is recorded as an `UploadRecord`.
3. Archive is extracted into a build workspace under `data/build-jobs/`.
4. The code locates a build-project root by finding `package.json`; when no package file exists, it locates a static site root with `index.html` or a single HTML entry.
5. Build projects install dependencies with `pnpm` or `npm`; static HTML packages skip dependency installation.
6. Build projects run their `build` script; static HTML packages skip the build.
7. Build-project `dist/` output, or the static site root, is validated and normalized.
8. Published files are copied into `data/prototypes/<userId>/<product>/<version>/`.
9. A source snapshot is copied into `data/source-snapshots/<userId>/<product>/<version>/`.
10. `ProductVersion` is marked `published`, and default version may be assigned automatically.
11. The publish path schedules a source-index build for the version.
12. A process-level background source-index loop rescans `pending` and `failed` published snapshots and persists summary and lookup artifacts for MCP high-level tools.

Current upload constraints:

- only `.zip` uploads are accepted by the API; the upload dropzone also supports dragging or selecting a folder, packaging it into a `.zip` in the browser via `lib/ui/folder-upload.ts` (`fflate`) while ignoring `node_modules`, `.git`, `__MACOSX`, `.DS_Store`, and `Thumbs.db`
- as a server-side fallback, `extractZipToTemp`, `findFileRoot`, and `findStaticSiteRoot` in `lib/server/fs-utils.ts` skip `node_modules`, `.git`, and `__MACOSX` entries/directories (and `.DS_Store` / `Thumbs.db` files during extraction)
- an archive must contain either a `package.json` with a `build` script, or a static HTML entry (`index.html` or one uniquely named `.html` file)
- only `pnpm` and `npm` are supported for build projects
- build-project output must come from `dist/`; static HTML packages publish their detected site root
- static HTML packages with a non-`index.html` entry receive an `index.html` copy for the fixed preview entry URL
- multiple HTML entries without `index.html` are rejected instead of being selected arbitrarily
- `dist/index.html` must use relative asset paths
- root-absolute asset references like `/assets/...` are rejected

## Preview and Annotation Model

Preview is driven by published versions, manifest resolution, and capability share tokens.
The legacy `/prototypes/<ownerId>/<productKey>/<version>/...` direct route has been removed.

Relevant files:

- [app/[locale]/(workspace)/preview/page.tsx](/D:/Work/prototype-manage-tool/app/[locale]/(workspace)/preview/page.tsx)
- [app/[locale]/(preview)/s/[token]/page.tsx](/D:/Work/prototype-manage-tool/app/[locale]/(preview)/s/[token]/page.tsx)
- [app/p/[token]/[...slug]/route.ts](/D:/Work/prototype-manage-tool/app/p/[token]/[...slug]/route.ts)
- [components/preview/preview-product-list.tsx](/D:/Work/prototype-manage-tool/components/preview/preview-product-list.tsx)
- [components/preview/preview-viewer-dialog.tsx](/D:/Work/prototype-manage-tool/components/preview/preview-viewer-dialog.tsx)
- [components/annotations/prototype-annotation-stage.tsx](/D:/Work/prototype-manage-tool/components/annotations/prototype-annotation-stage.tsx)
- [lib/domain/annotation.ts](/D:/Work/prototype-manage-tool/lib/domain/annotation.ts)
- [lib/server/share-service.ts](/D:/Work/prototype-manage-tool/lib/server/share-service.ts)
- [lib/server/annotation-service.ts](/D:/Work/prototype-manage-tool/lib/server/annotation-service.ts)
- [lib/ui/dom-anchor.ts](/D:/Work/prototype-manage-tool/lib/ui/dom-anchor.ts)
- [lib/server/manifest-service.ts](/D:/Work/prototype-manage-tool/lib/server/manifest-service.ts)
- [lib/domain/preview.ts](/D:/Work/prototype-manage-tool/lib/domain/preview.ts)

Key runtime rules:

- `ProductVersion.entryUrl` stores the locale-neutral share route `/s/<token>`, which `proxy.ts` negotiates to `/[locale]/s/[token]`.
- Published static files are served only through `/p/<token>/<...slug>` (excluded from `next-intl` in `proxy.ts` via `p(?:/|$)`), validating an active `PrototypeShare` token and `status === 'published'`.
- Share pages and `/api/shares/[token]/*` endpoints allow anonymous viewing, commenting, and replies without registration; anonymous visitors receive an `HttpOnly` `pmt_guest_token` cookie stored only as a SHA-256 hash (`guestTokenHash`) for edit/delete ownership.
- Owner exclusive notes (`kind: 'owner_note'`) are highlighted with semantic `warning` tokens and may only be created, edited, deleted, or resolved by the authenticated prototype owner or an admin (`403` otherwise); anonymous users may still reply to them when `allowComments` is enabled.
- Each published `ProductVersion` uses a single fixed share token created on publish (and backfilled by `getManifest()` if missing); taking a version offline makes the token inaccessible (`status !== 'published'`), and deleting a version cascades to remove the share and annotations. Share management/rotate API routes have been intentionally removed.
- `getManifest()` lazily backfills an active `PrototypeShare` for any published version missing one.
- The annotation overlay renders in the parent shell over a strictly aligned same-origin `iframe`, avoiding modifications to published static HTML artifacts.

Locale behavior:

- unprefixed app routes default to `zh`
- English app routes live under `/en/*`
- locale switching is route-based via `next-intl`, not browser-local storage

## MCP Model

Relevant files:

- [app/api/mcp/route.ts](/D:/Work/prototype-manage-tool/app/api/mcp/route.ts)
- [lib/server/prototype-mcp-auth.ts](/D:/Work/prototype-manage-tool/lib/server/prototype-mcp-auth.ts)
- [lib/server/prototype-mcp-server.ts](/D:/Work/prototype-manage-tool/lib/server/prototype-mcp-server.ts)
- [lib/server/source-snapshot-service.ts](/D:/Work/prototype-manage-tool/lib/server/source-snapshot-service.ts)
- [lib/server/source-index-service.ts](/D:/Work/prototype-manage-tool/lib/server/source-index-service.ts)

This repository exposes a remote MCP endpoint over stateless Streamable HTTP.

Contract:

- route: `POST /api/mcp`
- auth: `Authorization: Bearer <user-scoped MCP key>`
- MCP keys are created by logged-in users from `/settings`
- each key is limited to the products explicitly authorized on that key
- `GET /api/mcp` and `DELETE /api/mcp` intentionally return `405`

Current MCP tools:

- `list_products`
- `list_versions`
- `resolve_version`
- `get_source_tree`
- `read_source_file`
- `search_source_files`
- `get_codebase_summary`
- `search_with_context`
- `get_component_context`
- `get_type_definitions`
- `get_source_index_status`

Current product decisions:

- only published versions are exposed
- only snapshots with `status=ready` are exposed
- source-index-backed MCP tools return index lifecycle status instead of throwing when async indexing is still pending
- MCP read/query requests must not synchronously trigger source-index backfill scans
- MCP source file and tree paths must stay rooted to the resolved snapshot directory; sibling-version traversal such as `../v10/...` must be rejected
- there is no page-to-file mapping yet
- source access includes semantic source-index queries for codebase summary, component context, type definitions, and contextual usage lookup

## Configuration and Storage

Source of truth:
- [lib/config.ts](/D:/Work/prototype-manage-tool/lib/config.ts)
- [prisma.config.ts](/D:/Work/prototype-manage-tool/prisma.config.ts)
- [lib/prisma.ts](/D:/Work/prototype-manage-tool/lib/prisma.ts)

New focused runtime modules & behaviors:

- `lib/server/path-safety.ts` & `lib/server/multipart-upload.ts`: enforce realpath/no-symlink file access checks, web streaming responses (`X-Content-Type-Options: nosniff` on `/p/*` and downloads), and streaming `busboy` multipart upload parsing with early `Content-Length` and byte-limit enforcement.
- `lib/server/build-job-service.ts`: runs installs/builds with an env allowlist, step timeouts with process-group termination, capped logs, `UploadRecord.versionId` binding, startup recovery, and post-job workspace cleanup (`extract`, `node_modules`, per-job cache).
- `lib/server/source-index-builder.ts` & `scripts/source-index-worker.ts`: execute `ts-morph` indexing in a constrained subprocess with file/size limits, bounded retry backoff (`indexAttempts` / `indexNextRetryAt`), and an LRU cache in `lib/server/source-index-service.ts`.
- `Dockerfile` / `docker/entrypoint.sh` / `compose.yml`: validate `AUTH_SECRET` on startup, chown `/app/data` to `node:node` when started as root, drop privileges with `su-exec node`, and enforce `mem_limit`.

Important env vars:

- `APP_URL`
- `AUTH_URL` (public origin used by Auth.js for login callbacks and sign-out redirects; must match the browser-facing URL, passed through in `compose.yml`)
- `APP_MEM_LIMIT` (default `2g` in `compose.yml`)
- `AUTH_SECRET` (validated in `docker/entrypoint.sh`: non-empty, length >= 32, non-placeholder)
- `ADMIN_EMAIL` (optional env-managed admin email)
- `ADMIN_PASSWORD_HASH` (recommended `salt:hash` from `pnpm admin:hash-password`; env is the single source of truth for the admin password)
- `ADMIN_PASSWORD` (optional plaintext fallback for local development)
- `DATA_DIR`
- `DATABASE_URL`
- `UPLOAD_MAX_MB`
- `UPLOAD_MAX_EXTRACTED_MB` (default `1024`)
- `UPLOAD_MAX_ENTRIES` (default `20000`)
- `BUILD_JOB_INSTALL_TIMEOUT_MS` (default `600000`)
- `BUILD_JOB_BUILD_TIMEOUT_MS` (default `300000`)
- `SOURCE_INDEX_MAX_FILES` (default `5000`)
- `SOURCE_INDEX_MAX_TOTAL_MB` (default `50`)
- `SOURCE_INDEX_TIMEOUT_MS` (default `120000`)
- `SOURCE_INDEX_MAX_MEMORY_MB` (default `768`)
- `MCP_TOKEN_ENCRYPTION_KEY` (empty/whitespace values fall back to `AUTH_SECRET`; set explicitly in production so rotating `AUTH_SECRET` does not break existing keys)

Notes:

- `DATABASE_URL` remains the Prisma-facing source of truth for both CLI commands and runtime access.
- Relative local SQLite URLs such as `file:../data/sqlite/app.db` are resolved via `prisma.config.ts` for Prisma CLI commands and normalized in `lib/prisma.ts` for the runtime adapter.

Resolved directories:

- `data/sqlite`
- `data/uploads-temp`
- `data/build-jobs`
- `data/prototypes`
- `data/source-snapshots`

Bootstrap behavior lives in [lib/server/fs-utils.ts](/D:/Work/prototype-manage-tool/lib/server/fs-utils.ts).

## System Management and Admin Scoping

- Environment variables (`ADMIN_EMAIL` plus `ADMIN_PASSWORD_HASH` or `ADMIN_PASSWORD`) bootstrap and maintain the single env-managed admin account via `lib/server/admin-bootstrap.ts` and `scripts/bootstrap-admin.ts`.
- Password changes via `/api/settings/password` and `/api/system/users/[userId]/password` are blocked for the env-managed admin email (`password_managed_by_env`).
- Admin-only pages live under `app/[locale]/(workspace)/system/` and are guarded by `requireAdminPage(locale)`.
- Admin-only APIs live under `app/api/system/` and are guarded by `requireAdminApiUser()`.
- Existing user-scoped API routes accept `?asUserId=<userId>` (and `asUserId` FormData field on uploads) via `resolveApiAccessScope()` in `lib/server/access-scope.ts`: non-admins receive `403`, missing targets return `404`, and impersonated mutations write to `AdminAuditLog`.
- Admin UI surfaces reuse `AdminProductListPage`, `AdminDashboard`, and `McpKeysSettings` with optional `scopeUserId`, `detailHrefBuilder`, and `backHref` props.

## Testing Guidance

Primary commands:

```bash
pnpm test
pnpm typecheck
pnpm build
```

There are targeted tests for the most important backend flows. If you change one of these areas, run the nearest targeted tests first:

- source snapshots and MCP: `tests/source-snapshots/source-snapshot-service.test.ts`, `tests/source-snapshots/source-index-service.test.ts`, `tests/mcp/mcp-route.test.ts`
- upload/build flow: `tests/upload/upload-service.test.ts`, `tests/build-jobs/build-job-service-source-snapshot.test.ts`
- shares, asset proxy, and DOM annotations: `tests/annotations/*.test.ts`, `tests/routes/prototype-asset-route.test.ts`, `tests/routes/shares-annotations-route.test.ts`

## Release Rules

This repository has an explicit release contract. Do not cut or update releases casually.

Source of truth:

- [package.json](/D:/Work/prototype-manage-tool/package.json)
- [CHANGELOG.md](/D:/Work/prototype-manage-tool/CHANGELOG.md)
- [docker-publish.yml](/D:/Work/prototype-manage-tool/.github/workflows/docker-publish.yml)
- [scripts/prepare-release-notes.mjs](/D:/Work/prototype-manage-tool/scripts/prepare-release-notes.mjs)

Rules:

- Every Git tag intended for release must use the form `vX.Y.Z`.
- The tag version must exactly match `package.json#version`.
- `CHANGELOG.md` must contain a matching `## X.Y.Z` section before the tag is created.
- The changelog is the release-notes source of truth. GitHub Releases should reuse the matching version section from `CHANGELOG.md`.
- `docker-publish.yml` publishes Docker images on `master` and on `v*` tags, but the GitHub Release notes flow only runs on tags.
- On a tag build, the workflow validates the tag against `package.json`, extracts the matching changelog section, and writes it into the GitHub Release.

Practical guidance:

- All commits must use standard Conventional Commits messages such as `feat:`, `fix:`, `docs:`, `refactor:`, or `chore:`.
- Only release-preparation or release commits may modify `CHANGELOG.md`. Routine feature, fix, refactor, docs, or chore commits must leave `CHANGELOG.md` unchanged.
- If you introduce a new release version, update `package.json#version` and add the matching changelog section together.
- When preparing a release version, review the commits since the previous released tag and ensure the target `CHANGELOG.md` section covers all user-visible and operator-visible changes from that range before tagging.
- Do not add changelog entries for versions that do not have a real git tag in repository history.
- Do not create or move tags from inside routine code changes unless the user explicitly asks for release work.

## Change Guidance for Agents

Prefer these rules when editing:

- Before making code changes, re-read this `AGENTS.md` and update it in the same branch when the implementation or workflow conventions here become stale.
- Before adding or modifying any UI surface, read `DESIGN.md` and reuse `components/patterns/*` and semantic theme tokens from `app/globals.css`. Avoid hardcoded Tailwind palette classes (`bg-white`, `bg-slate-*`, `text-slate-*`, `bg-sky-*`) and arbitrary pixel radii (`rounded-[16px]`).
- Keep code maintainable. If a file becomes too long, too dense, or starts mixing multiple responsibilities, split it into focused modules instead of continuing to grow a monolith.
- After finishing code changes, do a final pass on this `AGENTS.md` and update it in the same branch if the implementation details, workflow conventions, or agent guidance changed.
- Keep business rules in `lib/domain` or `lib/server`, not inside route handlers.
- Keep route handlers thin. Validate input, call service layer, serialize output.
- Preserve user isolation. Product/version/upload/build-job queries must scope by the authenticated user unless the task is explicitly MCP-related.
- Preserve path-safety checks. Filesystem writes should remain constrained to configured roots.
- Do not expose unpublished versions through preview or MCP unless the product decision changes explicitly.
- Be careful with default-version behavior. Deleting or offlining a published default should promote another published version when possible.
- Preserve the distinction between published artifacts and source snapshots. They serve different use cases.
- Do not introduce a migration-dependent workflow unless you also update local/dev/docker setup. Current repo behavior is still `db:push`-first.

## Fast Orientation for Common Tasks

If the task is about:

- upload/build failures: start in [lib/server/build-job-service.ts](/D:/Work/prototype-manage-tool/lib/server/build-job-service.ts)
- publish/default/offline/delete behavior: start in [lib/server/upload-service.ts](/D:/Work/prototype-manage-tool/lib/server/upload-service.ts)
- preview selection or broken preview routing: start in [lib/server/manifest-service.ts](/D:/Work/prototype-manage-tool/lib/server/manifest-service.ts), [lib/server/share-service.ts](/D:/Work/prototype-manage-tool/lib/server/share-service.ts), and [app/p/[token]/[...slug]/route.ts](/D:/Work/prototype-manage-tool/app/p/[token]/[...slug]/route.ts)
- DOM node selection, share page, or annotations: start in [app/[locale]/(preview)/s/[token]/page.tsx](/D:/Work/prototype-manage-tool/app/[locale]/(preview)/s/[token]/page.tsx), [components/annotations/prototype-annotation-stage.tsx](/D:/Work/prototype-manage-tool/components/annotations/prototype-annotation-stage.tsx), [lib/ui/dom-anchor.ts](/D:/Work/prototype-manage-tool/lib/ui/dom-anchor.ts), and [lib/server/annotation-service.ts](/D:/Work/prototype-manage-tool/lib/server/annotation-service.ts)
- locale-aware page routing or translation issues: start in [proxy.ts](/D:/Work/prototype-manage-tool/proxy.ts), [i18n/routing.ts](/D:/Work/prototype-manage-tool/i18n/routing.ts), [i18n/request.ts](/D:/Work/prototype-manage-tool/i18n/request.ts), and [app/[locale]/layout.tsx](/D:/Work/prototype-manage-tool/app/[locale]/layout.tsx)
- MCP connectivity or tool behavior: start in [app/api/mcp/route.ts](/D:/Work/prototype-manage-tool/app/api/mcp/route.ts) and [lib/server/prototype-mcp-server.ts](/D:/Work/prototype-manage-tool/lib/server/prototype-mcp-server.ts)
- source read/search correctness: start in [lib/server/source-snapshot-service.ts](/D:/Work/prototype-manage-tool/lib/server/source-snapshot-service.ts)
- source index summaries, context search, and component/type lookup: start in [lib/server/source-index-service.ts](/D:/Work/prototype-manage-tool/lib/server/source-index-service.ts)
- admin UI bugs: start in [components/admin-dashboard.tsx](/D:/Work/prototype-manage-tool/components/admin-dashboard.tsx), then inspect `components/admin/hooks/*`, `components/admin/panels/*`, and `components/admin/dialogs/*` as needed
- preview UI bugs: start in [components/preview/preview-product-list.tsx](/D:/Work/prototype-manage-tool/components/preview/preview-product-list.tsx) and [components/preview/preview-viewer-dialog.tsx](/D:/Work/prototype-manage-tool/components/preview/preview-viewer-dialog.tsx)

## Known Non-Goals

These are not implemented right now, so do not assume they exist:

- page-to-source-file mapping
- semantic source understanding beyond the current source-index-backed MCP summaries, component/type lookup, and contextual usage graph
- exposing unpublished or draft versions over MCP
- migration-driven deployment as the primary workflow

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
