# Mind

Mind is an AI-powered software development environment for architecture planning, project context management, codebase intelligence and open-source component integration.

This repository contains the Mind application: a Next.js 16 (App Router) frontend and backend, a 3D Project Context Graph, an Open Source Explorer, and the Design Importer with a UI/UX User Flow & Interaction Graph.

## Feature overview

- **Landing page and authentication** — marketing page, email/password sign-in and sign-up, session handling. The authentication provider is a local preview implementation that stores users and sessions in browser storage (passwords are hashed in the browser). It is not a production identity provider.
- **Command Center** — project list, templates, activity feed, account settings and integrations overview. Demo account: `architect@example.com` / `minddemo` (the sign-in page also has a "Fill details" button).
- **Project workspace** — architecture canvas, database schema editor, API/security/infrastructure/documentation lenses, AI planning (model-backed when configured, local rules otherwise), and the project sidebar.
- **Project Context Graph** — an interactive 3D graph of project entities (services, frontend, data, APIs, security, infrastructure, documents, requirements, decisions, integrations) with clusters, filters, a contextual node inspector, and provenance for every node and edge. Approved design and open-source imports appear as their own clusters. Node context (description, type, workspace, status, source, provenance, metadata, incoming and outgoing relationships, and related dependencies) is shown in the inspector.
- **Open Source Explorer** — GitHub repository discovery, pinned-commit static analysis, 3D repository graph, dependency-aware selection, compatibility and license analysis, file-level integration proposals with explicit approval, rollback, and provider-backed assistant. Files are stored in the project record; Mind never runs repository code.
- **Design Importer** — project-scoped design import, inspection, compatibility analysis, selective integration, proposal approval and rollback. See below.
- **UI/UX User Flow & Interaction Graph** — interactive directed multigraph editor, static extraction from stored frontend files, design-based proposed journeys, simulation and automated flow analysis. See below.

## Tech stack

- Next.js 16.5 (App Router, route handlers, `runtime = "nodejs"` for backend routes)
- React 19, TypeScript, Tailwind CSS 4 (imported through PostCSS; most UI styling is hand-written CSS)
- `motion` for motion, `three` + `react-force-graph-3d` for the 3D Project Context Graph
- No test framework is installed. Verification is done with TypeScript checks, production builds and API/browser checks.

## Getting started

Requirements: Node.js 20+ and npm.

```bash
npm ci          # install exact dependencies from package-lock.json
npm run dev     # development server on http://localhost:3000
npm run typecheck
npm run build
npm run start   # production server on http://localhost:3000
```

The app works without any environment variables for the preview authentication, local repository analysis and deterministic design analysis.

### Environment variables

Copy `.env.example` to `.env.local` and set only what you need. Never commit real values.

| Variable | Required | Purpose |
| --- | --- | --- |
| `GITHUB_TOKEN` (or `GH_TOKEN`) | No | Server-side GitHub access for private repositories and higher rate limits in the Open Source Explorer and GitHub design imports. Without it, only public repositories within GitHub's anonymous rate limit work. Never expose this value to the browser. |
| `MIND_DATA_DIR` | No | Directory for server-side design records and assets. Default: `.data/designs`. |
| `MIND_PLANNING_API_KEY` | No | API key for the model-backed project planning service. Without it, planning falls back to local deterministic output. |
| `MIND_PLANNING_BASE_URL` | No | OpenAI-compatible base URL for planning. |
| `MIND_PLANNING_MODEL` | No | Model name for planning. |
| `MIND_OSE_VERBOSE` | No | Enables verbose Open Source Explorer server logs. |

## Architecture

```
src/
  app/
    page.tsx, login/, signup/        Landing and auth pages
    (command)/app/                   Protected Command Center routes
    app/project/[id]/                Project workspace route
    api/
      plan/, integrations/, graph/   Planning, provider status, graph intelligence
      opensource/                    Repository search, analysis, files, assistant, scope, proposal
      designs/                       Design import, records, compatibility, proposal, ask, assets, flows
    app.css, workspace.css, opensource.css, designs.css, ...
  components/
    auth-gate.tsx, profile-menu.tsx  Session guard and account menu (sign-out)
    command-center.tsx               Command Center
    workspace/
      workspace-page.tsx             Project workspace shell and state
      project-context-graph.tsx      3D Project Context Graph + node inspector
      open-source-explorer.tsx       Open Source Explorer UI
      design-importer.tsx            Design Importer UI (import, library, inspection, integration)
      design-proposal.tsx            File-level proposal review and explicit approval
      flow-graph.tsx                 UI/UX flow graph editor, simulation and analysis
  lib/
    auth-service.ts, auth-context.tsx, project-service.ts
    context-graph.ts, graph-intelligence.ts
    opensource/                      GitHub, tar, license, analysis, integration, apply
    design/
      types.ts                       DesignSpec and proposal data model
      extract.ts                     Deterministic extraction pipeline
      integrate.ts                   Compatibility, selective scope, proposal, apply/revert, assistant
      flows.ts                       UI/UX flow graph model, extraction, design generation, analysis
      store.ts                       Server-side design persistence with project/owner isolation
```

### Persistence

- Project records (canvas, schemas, plans, workspaces, applied open-source integrations, applied design integrations, saved UI flow graphs) are stored by `src/lib/project-service.ts` in the browser workspace store under `mind.preview.workspace.v1`, per user. This is the existing preview persistence architecture.
- Imported design records, extracted DesignSpecs, source files for template/GitHub imports, security findings and preview assets are persisted on the server under `.data/designs/` (override with `MIND_DATA_DIR`) with an in-memory fallback. Every read checks `projectId` and `userId`.
- Saved UI/UX flow graphs live in the project record (`project.uiFlows`) and persist between sessions with the project.
- No secrets are stored in `localStorage` or `sessionStorage`. Session keys hold only a user id and timestamp.

## Design Importer

Open a project workspace and choose **Design Importer** (palette icon) in the left rail.

### Import sources

| Source | What Mind does | Notes |
| --- | --- | --- |
| Image (PNG, JPG, JPEG, WebP) | Reads dimensions; samples dominant colors from non-interlaced 8-bit PNG pixels; builds an inferred page/component structure. | Up to 8 MB. Typography, spacing and layout are inferred and labelled as such. No OCR is performed. |
| DESIGN.md / Markdown / plain text | Deterministic parsing of colors, fonts, spacing, radii, shadows, pages, components, navigation, interactions, breakpoints and accessibility notes. | Up to 512 KB. |
| Frontend ZIP | Safe central-directory reader with path-traversal rejection, per-file and total size limits and archive-bomb protection. Inspects manifests, framework, styling, routes/pages, components (props, variants, excerpts), tokens, assets, fonts, license and secret patterns. | Up to 40 MB. Scripts are never executed; only stored/deflated entries are read. |
| Public GitHub repository | Uses the existing GitHub client: repository metadata, pinned commit SHA, tarball download and safe extraction, then the same frontend inspection. | Private repositories need a server `GITHUB_TOKEN`. No tokens are requested in chat. |
| Website URL | Server-side fetch with SSRF protection (public addresses only, redirect cap), static HTML parsing of landmarks, headings, links, colors, fonts, breakpoints and forms. | Respects access restrictions: 401/403 stops and reports; no bypass attempts. External stylesheets and scripts are not run. |
| Text design idea | Deterministic keyword rules turn the description into proposed tokens, components, navigation, breakpoints and interactions. | Every element is marked `proposed`. No AI model is used for this conversion. |

Every import produces one normalized `DesignSpec` containing tokens, pages, components (hierarchy, props, variants, token use), assets and original paths, navigation, breakpoints, interactions, accessibility requirements, framework/package requirements, provenance, confidence counts and unresolved assumptions. Evidence is marked `observed`, `inferred` or `proposed`.

### Inspection workspace

- Preview: original image, or a static HTML preview generated from the DesignSpec inside a sandboxed iframe (`sandbox=""`, scripts disabled), or a text/token summary.
- Pages & components: pages, component tree, selected component details, source files explorer for template/GitHub imports.
- Tokens: full token table with evidence and confidence, plus breakpoints, navigation, interactions, accessibility and assets.
- Compatibility: compares the DesignSpec with the current project record (framework, styling, component names, routes, dependencies, tokens, fonts, assets, license) and reports compatible, reusable, adaptation and conflict findings.
- Selective integration: choose individual pages, components, tokens and assets. Build a file-level proposal under a fresh `designs/<name>/` folder. No existing file is overwritten.
- Ask Mind: local grounded Q&A over the DesignSpec and project profile. Answers are labelled `analysis` or `recommendation`, include citations, and never modify files.
- Compare: compare tokens, pages, components and frameworks between two designs in the same project.
- Import & analysis: source metadata, license obligations, extraction notes, assumptions and security findings.
- Library: rename, inspect, archive, restore and delete designs for the current project. Designs are isolated by project and owner.

### Proposal, approval, rollback and coding agents

A proposal lists selected scope items with source, destination, dependencies, conflicts and adaptations; generated or imported files; a unified patch; license obligations and attribution; and small self-contained coding-agent tasks (DesignSpec sections, project context, target files, changes, constraints, dependencies, acceptance criteria, validation). Tasks can be copied or downloaded.

Nothing changes until **Approve and apply** is pressed. Approval stores the files in the project record under `project.designImports`, adds canvas nodes for selected pages/components, links them, and adds design entities (design system cluster, design tokens, pages, components, dependencies) with `design-import` provenance to the Project Context Graph. **Roll back** removes the created nodes, edges and stored files.

If no license is detected in a ZIP or GitHub source, code reuse is blocked by default: source component/page files are not copied, only tokens and generated starters can be proposed, and a conflict is reported. A coding-agent connection is not configured in this workspace, so tasks are handed off by copy/download; Mind does not dispatch them automatically.

## UI/UX User Flow & Interaction Graph

Open **Design Importer → User Flows**. This graph is separate from the Project Context Graph; nodes and edges reference routes, components, APIs and auth services through fields, but the two graphs keep different responsibilities.

- **Directed multigraph model**: nodes have id, project id, category (page, loading, error, success, modal, dropdown, form, empty, auth, notification, responsive, custom), name, description, route/component/API/auth references, state, position, provenance (`discovered`, `imported`, `inferred`, `manual`), verification (`verified`, `proposed`, `unverified`), group and annotations. Edges have source, target, transition type (14 types such as navigate, click, submit, redirect, conditional, auth, API, retry, back, modal open/close, timed, error, fallback), trigger, condition, component/API reference, provenance and verification. Cycles are allowed; multiple different transitions between the same nodes are allowed.
- **Automatic extraction**: static text analysis of frontend code stored in the project record (applied design imports and applied open-source imports) plus routes on the architecture canvas and documented API plan endpoints. Detects Next.js/Pages/HTML routes, `Link`/`href` navigation, router navigation calls, auth redirects, forms, conditional success/error rendering patterns, buttons with state handlers, `fetch` calls and loading flags. Only findings supported by the files are created; unconfirmed inferences are marked unverified.
- **Design-based generation**: proposes a journey from an imported design's pages, components, navigation and interaction rules. Imported pages are marked imported; all inferred transitions and states are marked unverified.
- **Manual editing**: add nodes by category, drag to move, pan/zoom/fit, search, filter by category, connect nodes (Connect mode), edit every node and edge property in the inspector, add annotations, shift-select and group/collapse/ungroup, delete, undo/redo, switch between saved flows, and autosave to the project record.
- **Simulation**: choose a start page, toggle "signed in" and "next attempt fails", walk transitions, see conditions evaluated where readable, and see unverified transitions clearly marked. Simulation follows the graph only; it is not a live application preview.
- **Analysis**: dead ends, unreachable pages, unconnected pages, missing error/loading/success states around async transitions, broken transitions, long journeys, long non-intentional loops, duplicate route nodes, unlabeled navigation transitions, unverified transitions and missing responsive navigation modelling. Intentional cycles (auth, retry, back, modal open/close, timed) are not flagged as problems.

## Security and reliability

- Upload type, size and extension checks on the client and server.
- ZIP/TAR extraction rejects absolute paths, `..` traversal, encrypted entries and oversized entries/totals; archives are read in memory only.
- Imported source is read as text; no imported script, install hook or binary is executed. Preview HTML is generated from the DesignSpec and rendered with scripts disabled.
- Website fetching rejects localhost, private IP ranges and credential-bearing URLs, and limits redirects and response size.
- Secret-pattern scanning reports possible credentials with redaction; findings never contain the secret value. `.env` files in archives are skipped and reported.
- License detection reuses the Open Source Explorer license classifier; no-license code reuse is blocked.
- Imported content cannot change Mind's system behaviour: the local assistant uses fixed answer templates over stored spec data, and agent task markdown explicitly instructs agents to treat imported content as untrusted data.

## Known limitations

- Authentication and workspace storage are the existing preview implementation (client-side browser storage). There is no production backend identity or database service in this repository.
- Design analysis is deterministic. No AI model is used for design extraction, compatibility, proposals or Q&A; those features report that limitation in their UI.
- Website import analyses static HTML and inline CSS only; it does not download external stylesheets, render JavaScript or bypass access controls.
- Image import extracts dimensions and PNG palette colors; it does not do OCR or pixel-accurate layout/typography detection.
- Binary assets from template/ZIP imports are listed with original paths but not copied into text proposals.
- The coding-agent bridge is not configured; agent tasks are generated for manual handoff by copy or download.
- GitHub design imports rely on the server `GITHUB_TOKEN` for private repositories and higher rate limits.
- The project workspace stores applied files in the project record, not on a real filesystem; coding agents apply the proposal/patch to an actual codebase.
