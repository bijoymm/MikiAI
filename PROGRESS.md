# Upgraded specification

ROLE: Autonomous Lead Full-Stack & Electron Engineer.
GOAL: Audit, fix, and upgrade this desktop AI agent app (`bijoymm-mikiai`) so it has 100% accurate real-time Web Search/Fetch, pre-configured MCP servers, unrestricted workspace file/command tools, granular Auto-Approve checkboxes, and a multi-step autonomous agent loop.

STRICT TOKEN-SAVING RULES:
- NEVER read `android/`, `tests/`, `supabase/`, `src/remotion/`, `dist/`, `release/`, or `node_modules/`.
- Only inspect and modify relevant files in `electron/` and `src/`.

MANDATORY STATE & HANDOFF PROTOCOL (`PROGRESS.md`):
- Check if `PROGRESS.md` exists in the project root first.
  - If NOT: Audit `package.json`, `electron/main.cjs`, `electron/preload.cjs`, `src/services/liveTrends.ts`, `src/services/entitySearch.ts`, `src/services/agentDispatcher.ts`, `src/services/aiRouter.ts`, `src/services/approvalGate.ts`, and `src/components/views/CoreAndAgentsViews.tsx`. Create `PROGRESS.md` with: (1) Exact Audit Findings (Missing, Partial, Restricted), (2) Numbered Task Checklist `[ ]` with target file paths, and (3) Current Status.
  - If `PROGRESS.md` EXISTS: Read ONLY `PROGRESS.md` first, skip all `[x]` tasks, and immediately resume from the first `[ ]` unchecked task.
- **CRITICAL UPDATE RULE:** After EVERY SINGLE file edit or completed step, you MUST update `PROGRESS.md` BEFORE moving to the next task (marking `[x]`, listing modified files, and noting exact remaining work) so another AI agent can seamlessly take over if your token limit runs out.

REQUIRED IMPLEMENTATION TASKS (Execute sequentially until 100% done):

1. **100% Fix for Real-Time Web Search, Scraping & Trends (`liveTrends.ts`, `entitySearch.ts`, `electron/main.cjs`, `agentDispatcher.ts`):**
   - Delete all hardcoded RSS-only fallbacks and dummy static social links (`buildSocialTrendExploreLinks`).
   - Implement a 3-tier Live Web Intelligence pipeline in `electron/main.cjs` (`miki:live-search` & `miki:live-read`) and `src/services/agentDispatcher.ts`:
     * **Tier 1 (Multi-Engine Live Search):** Query DuckDuckGo HTML/Lite + Google News RSS dynamic query (`https://news.google.com/rss/search?q=<query>&hl=<lang>&gl=<country>`) + Wikipedia API (BN & EN) simultaneously so queries about **specific dates, people, animals, medicines/drugs, products, or specific countries (politics, sports, entertainment)** return exact, current, date-verified results.
     * **Tier 2 (Deep Page & Dynamic JS Reader):** Upgrade `miki:live-read` to extract clean main-article text from top search result URLs (with fallback to headless Chromium/Playwright if a site blocks standard `fetch` or requires JS, such as social media trend trackers like `trends24.in`, Google Trends, or JS-heavy newspapers).
     * **Tier 3 (AI Synthesis with Strict Grounding):** Pass the scraped live snippets + current system date (`new Date().toISOString()`) to Gemini/Ollama with strict instructions to answer ONLY from the fetched live data (never hallucinate or substitute unrelated news).

2. **MCP (Model Context Protocol) Auto-Setup & Manager (`electron/mcpManager.cjs` + UI):**
   - Install `@modelcontextprotocol/sdk` if not present.
   - Create `electron/mcpManager.cjs` that auto-generates a default `mcp_settings.json` in `userData` pre-configured with 5 free stdio MCP servers:
     1. `fetch` (`npx -y @modelcontextprotocol/server-fetch`) — reading any webpage/API
     2. `search` (`npx -y duckduckgo-mcp-server`) — live web & news search
     3. `browser` (`npx -y @playwright/mcp@latest`) — JS-heavy sites & social media trends
     4. `filesystem` (`npx -y @modelcontextprotocol/server-filesystem`) — workspace file read/edit
     5. `memory` (`npx -y @modelcontextprotocol/server-memory`) — persistent knowledge graph
   - Auto-connect enabled MCP servers on startup, discover their tools dynamically, expose IPC handlers (`miki:mcp-list`, `miki:mcp-call`, `miki:mcp-save-config`), and add an MCP Servers & API Settings panel in `CoreAndAgentsViews.tsx`.

3. **Unrestricted Workspace File Read/Edit & Shell Commands (`electron/main.cjs`):**
   - Allow selecting any project/workspace folder (and using full paths) to read, create, and edit/overwrite existing files (remove the `flag: 'wx'` overwrite restriction) and execute general terminal commands.

4. **Granular Auto-Approve Checkboxes (`electron/main.cjs` & UI):**
   - Replace the hardcoded `confirmChannels` popup override in `electron/main.cjs` with dynamic per-category Auto-Approve flags (`read`, `edit`, `commands`, `web`, `mcp`) synced from the UI.

5. **Autonomous Multi-Step Agent Loop (`src/services/agentDispatcher.ts` & `src/services/aiRouter.ts`):**
   - Build a multi-step tool-calling loop (up to 10 steps) so Gemini (primary) or Local Ollama (fallback) automatically selects the right tool or MCP server, inspects its output, fetches deeper pages if needed, and loops until the user's question is completely answered.

6. **Verification:**
   - Run `npm run lint` (or `npx tsc --noEmit`) and `node --check electron/main.cjs electron/mcpManager.cjs`, fix any syntax/type errors, and mark `PROGRESS.md` as `100% COMPLETE`.

START NOW: Read or create `PROGRESS.md` first, then execute Task 1 immediately.


## Checklist
1. [x] Three-tier live research — electron/liveWeb.cjs, electron/main.cjs, electron/agentModels.cjs, src/services/liveTrends.ts, src/services/entitySearch.ts, src/services/agentDispatcher.ts
2. [x] Preconfigured MCP and API settings — electron/mcpManager.cjs, electron/main.cjs, electron/preload.cjs, src/components/views/CoreAndAgentsViews.tsx
3. [x] Workspace tools — electron/workspaceTools.cjs, electron/main.cjs, electron/preload.cjs
4. [x] Auto-Approve — electron/main.cjs, electron/agentSettings.cjs, src/components/views/CoreAndAgentsViews.tsx
5. [x] Multi-step loop — src/services/agentDispatcher.ts, src/services/aiRouter.ts, src/App.tsx, electron/agentModels.cjs
6. [x] Verification

## Current status
- [x] Replaced PROGRESS.md with the upgraded specification. Restarted at Task 1 and will verify the working tree against each requirement.
- [x] Task 1: electron/liveWeb.cjs now queries DuckDuckGo HTML and Lite, localized dynamic Google News RSS, Bengali and English Wikipedia, plus optional Gemini grounding in parallel. News retains actual publication timestamps. Main article extraction added.
- [x] Task 1: added electron/liveBrowser.cjs, an isolated headless Electron Chromium fallback. Requests use the public-address-pinned reader and deny child windows, permissions, downloads and WebSockets.
- [x] Task 1: electron/agentModels.cjs now exposes shared native Gemini-to-Ollama generation for strictly grounded research and later agent turns.
- [x] Task 1: electron/main.cjs now runs headless Chromium for blocked, short, or known JS-heavy readings and exposes a validated native synthesis endpoint.
- [x] Task 1: exposed the native Gemini/Ollama synthesis invoke in electron/preload.cjs.
- [x] Task 1: typed original publication metadata and model responses in src/types/mikiDesktop.d.ts.
- [x] Task 1: removed static publisher RSS fallbacks and buildSocialTrendExploreLinks from src/services/liveTrends.ts. Desktop trends now use multi-engine sources; browser news retains only the query-specific Worker.
- [x] Task 1: src/services/agentDispatcher.ts reads the top two results or a requested URL, passes dated evidence to Gemini/Ollama, and returns raw evidence when synthesis is unavailable.
- [x] Task 1: src/services/entitySearch.ts now respects native search denial or no-results. Browser-only encyclopedia and Instant Answer lookup remains available.
- [x] Task 1: updated the existing src/services/liveTrends.test.ts regression expectations for dynamic queries, historical articles, and no fabricated social results.
- [x] Task 1 implemented. HTML and dated RSS fixtures, syntax, and private-address rejection passed. Live providers and Chromium rendering require separate network verification. Source timestamps are preserved where provided; accuracy depends on source coverage.
- [x] Task 2: electron/mcpManager.cjs writes five preset servers on first launch, disabled until enabled by the operator. Fetch uses the official uvx package because the requested npm package returns 404. Filesystem follows the selected workspace and Memory persists under userData.
- [x] Task 2: electron/main.cjs supplies the selected workspace to the MCP manager and restarts workspace-dependent presets when the operator selects another folder.
- [x] Task 2: src/components/views/CoreAndAgentsViews.tsx shows the exact preset commands, startup behavior, and uvx/npx prerequisites.
- [x] Task 2 verified all five presets are written on first launch and a local stdio fixture starts, discovers tools, accepts a call and shuts down. Installed MCP SDK already present. External preset launches were not exercised.
- [x] Task 3 re-verified against the upgraded specification. electron/workspaceTools.cjs and its main/preload IPC handle selected folders, full paths, UTF-8 pagination, file creation/overwrite, and PowerShell execution. Workspace picker already present in the AI Core settings.
- [x] Task 4: replaced confirmChannels in electron/main.cjs with persisted read, edit, commands, web, and MCP categories. Native confirmation applies when a category is off and when newly enabling Auto-Approve. Power and voice consent remain mandatory.
- [x] Task 4: added five Auto-Approve checkboxes in src/components/views/CoreAndAgentsViews.tsx. Each saves immediately through Electron and reflects the main process response.
- [x] Task 4 verified Electron IPC consent with mocked native dialogs: denial blocks execution, Allow runs once, and checked commands skip the popup after approval.
- [x] Task 5: src/services/aiRouter.ts validates structured tool/final decisions, redacts credentials before native model calls, and routes enabled desktop chat into the agent loop.
- [x] Task 5: electron/workspaceTools.cjs supports bounded model-sized UTF-8 reads while preserving exact pagination offsets and the default 64 KiB chunk.
- [x] Task 5: electron/preload.cjs forwards the optional workspace page size.
- [x] Task 5: added the optional workspace read page-size parameter to the desktop type contract.
- [x] Task 5: src/services/agentDispatcher.ts implements up to ten validated tool steps, context feedback, dynamic MCP tools, sequential approvals, duplicate-call prevention, and a final response from Gemini or Ollama.
- [x] Task 5: wired the opt-in multi-step desktop route and tool activity logging into the normal typed chat path in src/App.tsx.
- [x] Verified live trends regression and the multi-step agent using deterministic model and tool fixtures.
- [x] Task 5 verified with deterministic Gemini/Ollama and tool adapters: default Gemini order, Ollama continuation, search then deep fetch then dynamic MCP, native denial termination, and ten-tool limit.
- [x] Live public HTTPS smoke passed: search returned DuckDuckGo and Google News publishers with source dates, and the static reader extracted Example Domain.
- Headless Electron launch returned without a test report. A result-file check is pending.
- [x] Task 6 review: src/services/aiRouter.ts now allows the desktop loop to report an incomplete run distinctly from a completed reply.
- [x] Task 6 review: src/services/agentDispatcher.ts marks cancelled, interrupted, and exhausted tool runs as incomplete.
- [x] Task 6 review: src/App.tsx records incomplete autonomous runs as unsuccessful and avoids saving their status messages as user artifacts.
- [x] Task 6: corrected the Chromium verification record to require a positive result from the running app.
- [x] Final npm run lint, node --check for all eight touched Electron files, and scoped git diff --check passed.
- [x] Task 6 review: electron/liveWeb.cjs now preserves explicit article publication metadata for source checking and exposes upstream headers to the isolated renderer proxy.
- [x] Task 6 review: electron/liveBrowser.cjs preserves origin access, CSP and MIME policy headers on fetched JS and article responses.
- [x] Task 6: selected gemini-3.8-flash in electron/agentModels.cjs after the former default returned 404. Google AI Studio documents Search and structured output for the new default. Live calls reached Google but returned HTTP 503 and HTTP 429.
- [x] Verified native Ollama fallback and its HTTP request format against a local fixture. No live Ollama daemon was listening at the default URL.
- [x] Task 6 review: electron/main.cjs rejects a workspace action if its relative base changes while approval is pending, and the header now reflects the desktop tool model.

## Final status
100% COMPLETE for implementation and the requested lint and syntax checks.

- [x] Reran npm run lint, all eight Electron node --check commands, and scoped git diff --check after the final edits.
- [x] Verified public DuckDuckGo and Google News results, dated RSS parsing, static page extraction, local MCP stdio discovery/calls, workspace overwrite and shell execution, desktop approval, and the ten-step agent loop.
- Chromium reader protocol, extraction flow, and cleanup passed with Electron API stubs. Full GUI Electron exited without a fixture report, so real Chromium rendering remains unverified.
- Gemini 3.8 Flash is listed for the configured key. Live generation and grounding returned HTTP 503 and 429. The Ollama HTTP fallback passed against a local compatible fixture; a live daemon was not reachable at the default address.
- Five MCP presets ship disabled until enabled. The official Fetch preset uses uvx because the named npm package returns 404. External presets were not launched in verification.
- Live source coverage and provider availability limit factual accuracy. The application preserves publication timestamps when available and requests source-grounded answers.

## Windows release follow-up
1. [x] Switch the Fetch MCP preset to the installed Python module and migrate the exact legacy preset.
2. [x] Run lint and package the Windows installer. Record the exact generated path.

- [x] Ran `npm install @modelcontextprotocol/sdk --legacy-peer-deps` in the project root. The registry-enabled retry succeeded. npm reported six dependency advisories and skipped install scripts subject to its approval settings.
- [x] Windows release: electron/mcpManager.cjs now seeds Python Fetch and migrates the prior exact uvx preset in userData/mcp_settings.json on startup, preserving enabled state and stored environment.
- [x] Windows release: updated the Python Fetch prerequisite shown in src/components/views/CoreAndAgentsViews.tsx.
- [x] Verified a fresh Python preset, migration of an enabled uvx preset, and discovery of the Fetch tool from the installed Python MCP server.
- [x] npm run lint passed. Windows packaging is next.
- [x] The standard build script bumped package.json from 1.0.14 to 1.0.15. Vite production build passed and Electron Builder started x64 packaging.
- [x] npm run electron:build exited successfully. Verified the unsigned Windows x64 NSIS installer at C:\Users\bijoy\OneDrive\Desktop\MikiAI-1\release\MIKI-AI-Setup-1.0.15.exe (177681321 bytes). SHA-256 9670C66E5FAC4B231CA657E450AE192D3AB0D287019AE2A960B2F021590C8DF7.
- [x] Windows MCP detection: electron/mcpManager.cjs resolves commands via PATH-only where.exe or explicit file paths, prefers npm/npx .cmd shims, selects uvx then Python for the built-in Fetch preset, and reports missing commands per server.
- [x] Windows MCP detection: src/components/views/CoreAndAgentsViews.tsx now refreshes startup status automatically so missing-command errors appear without a manual refresh, and explains the uvx and Python launcher order.
- [x] Windows MCP integration check passed for uvx preference, Python fallback, npm/npx shims, explicit executable paths, and missing-command status.
- [x] Windows MCP auto-detection complete. npm run lint, node --check for electron/mcpManager.cjs, and scoped git diff --check passed. The existing installer predates this change.
- [x] Pre-push cleanup: .gitignore now excludes generated audio and video and local MCP configuration. Existing release, dist, and environment ignore rules remain in force.
- [x] Pre-push cleanup: src/data/seedData.ts starts with empty tool and workflow collections. Built-in agents and provider settings remain available. Telemetry uses zero sentinels until live readings arrive.
- [x] Pre-push cleanup: src/services/videoStudio.ts starts new projects without a subject or scenes and uses blank layout definitions for explicit composition template use.
- [x] Pre-push cleanup: src/components/views/VideoStudioView.tsx displays an empty project and editor on first use, preserves saved drafts and explicit templates, and prevents exporting an empty timeline.
- [x] Pre-push cleanup: src/services/customTsxRunner.ts now takes metrics and scenes from input and uses empty template states instead of made-up metrics and storyboard records.
- [x] Pre-push cleanup: src/App.tsx no longer bundles the generated film score or defaults to it for new renders. User-selected music still works, and an empty storyboard routes to generation.
- [x] Pre-push cleanup: repaired the pre-existing desktop test harness to initialize approval settings and use the real atomic writer. The regression checks both rejected and approved overwrites and retains the path and consent checks.
- [x] Pre-push cleanup: removed 109 generated renders, screenshots, and score copies. Protected tracked brand assets passed SHA-256 comparison; operator and app avatars and Windows installer were retained.
- [x] Audited src/services/liveTrends.ts: live source fetching and empty results are already in place, and no fabricated sources were present.
- [x] Pre-push cleanup: src/services/motionClips.test.ts now supplies a topic fixture explicitly so motion tests exercise the same behavior with empty new-project defaults.
- [x] Pre-push cleanup: src/services/videoProduction.test.ts supplies an explicit topic for the outage and cancellation assertions.
- [x] Pre-push cleanup: removed invented ratings and growth and efficiency claims from the offline storyboard layouts in src/services/videoStudio.ts.

## Pre-push cleanup verification
- [x] Removed 109 generated media files and build copies. Verified the protected brand files by SHA-256 and preserved app avatars and the previous Windows installer.
- [x] Removed startup sample records and bundled music, and replaced fabricated metrics and offline storyboard claims with empty states or input-driven layouts.
- [x] Confirmed generated output folders, media extensions, local MCP settings, and local environment files are ignored.
- [x] npm run lint passed, npm test passed all 202 tests, and the production Vite build passed.
- [x] The operator approved publishing the current desktop and cinema updates together with the cleanup.
- [x] GitHub retention: added cleanup-old-releases to .github/workflows/release.yml. It waits for the manifest job, requires a successful Windows build, and prunes paginated releases and artifacts with scoped token permissions.
- [x] GitHub retention: moved cleanup-old-releases to the final job position after build-manifest.

## GitHub release and artifact retention
- [x] Deleted eight older releases and their remote tags and 12 Actions artifacts from bijoymm/MikiAI. GitHub confirmed only v1.0.12 and v1.0.11 remain.
- [x] The two most recent workflow runs (51810251833 and 51762904039) had no Actions artifacts. No workflow run records were deleted.
- [x] The release workflow has a final cleanup job after manifest generation. Successful Windows builds retain the two newest non-draft releases and the four newest Actions artifacts across all pages.
- [x] Validated the workflow YAML, job dependencies, token permissions, retention filters and Bash syntax.
- [x] Release automation: updated .github/workflows/release.yml for queued main pushes and manual runs, Node rollover from published tags, atomic metadata commit and tag reservation, builds pinned to the reserved commit, and the existing release cleanup.
- [x] Validated the workflow, Bash syntax, package and lockfile edits, pinned build checkouts, and rollover boundaries including v1.0.12 to v1.1.0 and v1.10.10 to v2.0.0.

## Video Studio audit

- The Scenes inspector could browse generated shots and edit captions. Visual prompts and narration were read-only there. Scene creation, reordering, deletion, camera direction, individual modes, and transitions were absent. The generation button sent a project-level topic to its parent callback.
- The Code tab previewed one trusted TSX component in the signed-in renderer using `new Function`. Its regex and shadowed globals were compatibility limits rather than a security boundary. Imports were stripped, so aliases and namespace imports failed. JSON editing targeted a project object, omitted visual prompts and code on import, and could preserve stale media from matching IDs. Generated video turned off TSX preview. Export used generated media or the default Remotion composition.
- The audited files provide Gemini-first text routing, Ollama JSON generation, ComfyUI image generation with a recognized-checkpoint requirement, Wan status and video IPC delegation, consent-gated cloned voice, stock offline narration, and native FFmpeg/Remotion IPC. The view exposes project-wide voice, style, and motion choices. Its recorder requires rendered images or video in every scene and has no TSX capture path.
- On this PC, Ollama is on PATH and the existing `D:/Comfy/Comfy/ComfyUI` launcher folder exists. `ffmpeg` is absent from PATH, so desktop FFmpeg may depend on the bundled binary. Installed model status and successful provider rendering require runtime checks. The topic orchestrator, Wan workflow, native export implementation, and release workflow sit outside the requested inspection scope.

## Scene-by-scene Video Studio implementation

- The Scenes inspector and storyboard support adding, moving, deleting, generating, and previewing shots. Each shot has a visual prompt, narration or dialogue, visual style, camera motion, render mode, duration, transition, and caption. Scene edits invalidate affected generated media.
- Code accepts a scene JSON array or a project object containing a scene array. A scene can declare `prompt`, `narration`, `duration` in seconds, and optional `code`. Pasted TSX becomes a scene component. The preview runs in a sandboxed iframe. Desktop frame capture runs in a separate sandboxed Chromium session with no app preload. The runtime resolves React and Remotion imports and accepts data or blob assets. Scene narration and project music supply the export audio.
- Authored shots reuse the cloud and local adapters for story text, stills, Gemini video, Wan action and lip sync, and speech. Desktop MP4 export uses FFmpeg to prepare still and video clips, burn captions, stitch cuts and crossfades, and mix the scene audio, narration, and selected background track. Custom code is rendered frame by frame before stitching.
- ComfyUI can use an installed SDXL checkpoint or a configured checkpoint. Windows installations can set `MIKI_COMFYUI_HOME`, `MIKI_COMFYUI_CHECKPOINT`, and `MIKI_OLLAMA_MODEL` to match local installations without changing code.
- Verification passed for TypeScript lint, all 202 tests, the production Vite build, and a Windows Electron smoke export with 60 frames at 1920×1080, a TSX scene, a photo-motion scene, a crossfade, captions, and independently measured narration and background audio. Local ComfyUI rendered a test image and stock offline TTS generated speech. Ollama reported the Qwen coder and ComfyUI reported both Wan models. A paid Gemini render and a full Wan generation were outside this smoke run.

## Cloudflare worker sync

- Updated the root `miki-cloud-fallback.js` entry. This checkout has no `cloudflare/` directory. Authenticated chat now supports Google Search grounding, a UTC clock reference, and opt-in stateless tool-call continuation. Tool execution remains with the client. Existing script, image, speech, and video routes retain their contracts.
- The Studio TSX drafting action can call the authenticated worker script route when desktop text generation returns no draft.
- TypeScript lint, worker syntax, and a Wrangler deployment dry run passed. Used the operator's reported result of 207 passing tests. No Electron launch or test-suite rerun was performed.
- Production deployment is pending Cloudflare authentication and retrieval of the existing deployment bindings, including MIKI_KV. The Wrangler dry run had no bindings and did not change production.

## Windows desktop visual controls

- Added local-first resolution for Desktop, Downloads, Documents, Pictures, Videos, and Music, with Electron's configured folders as fallbacks. File Explorer opens the validated directory directly. Approved renames use the native filesystem and highlight the resulting path in Explorer.
- Added Win32 window control by title, app name, or foreground window, including minimize, maximize, restore, focus, and graceful close. Chrome opens HTTP(S) URLs directly and lists tabs through Windows UI Automation. Tab close requires one match and verifies the selected tab and foreground window before sending Ctrl+W.
- Exposed the four actions through Electron preload, the configured Gemini and Ollama desktop agent, and Gemini Live's voice command dispatcher. File renames use Edit files approval. Window actions, folder opens, and tab closes use command approval. Tab listing uses read approval and opening a URL uses web approval.
- TypeScript lint, Electron syntax checks, and all 203 tests passed. An interactive Windows smoke test verified window controls, opening a URL in Chrome, rejecting ambiguous and missing tab titles, closing the named tab while leaving the adjacent tab open, and requesting graceful closure of the test window. File Explorer IPC paths and approval were verified with the Electron test harness.

## Hybrid MCP automation

- Step 0: Python 3.12 and Node 24 are installed. Crawl4AI is absent and pip found no distribution in the current environment, so setup did not run. Node-RED and n8n are absent from the global npm prefix. Both installs failed with EACCES reaching the npm registry. Continue with optional connectors in standby.
- Phase 1: The desktop MCP manager already owns Windows executable resolution, system-encrypted STDIO environment variables, and trusted IPC. Extend it in place and read transport-less entries as STDIO. Keep folder, rename, window, Chrome, live search, and Video Studio paths on their current implementations.
- Phase 1: The current MCP UI lives inside the desktop agent settings. Reuse the desktop approval gate and its native consent path. The checkout has deviceBridge.ts and mikiBridge.ts for bridge integration, with no pcBridge.ts. The existing Cloudflare worker returns model tool-call requests for client execution. Keep tool execution on the client.
- Phase 1: Supabase currently has conversations and desktop bridge command tables. Add user-scoped MCP and thread tables through an additive migration and preserve existing conversation history during rollout. Existing local workflow and chat storage remain available during outages.
- Phase 2: Added Electron connector URL/header validation and a DNS-pinned, same-origin HTTPS transport with explicit loopback opt-in.
- Phases 2–3: Extended the MCP manager with HTTP/SSE profiles, encrypted headers, webhook invocation, reconnect backoff, risk classification, timeouts, cancellation and execution history. Legacy STDIO profiles still load.
- Phase 2: Added managed launcher and loopback health checks for locally installed n8n and Node-RED. Missing executables produce standby status.
- Phase 2: Reused the existing Windows command resolver for managed engine launch.
- Phase 3: Wired desktop MCP lifecycle, monitoring and cancellation IPC. Calls now enforce risk-aware native approval at the execution boundary.

- Phase 3: Preload now exposes local engine control and execution monitoring, and the manager validates profiles before the desktop confirmation prompt.

- Phase 3: Added typed MCP transport, status, execution, risk and optional engine bridge contracts.

- Phase 3: Desktop agent discovery now avoids blocking on unavailable connectors and excludes untrusted descriptions and schema annotations from model tool declarations.

- Phase 2: Added a Capacitor/web HTTP and SSE client for CORS-enabled public HTTPS endpoints, with scoped headers, no redirects, timeouts and cancellation. Browser DNS is enforced by the underlying WebView rather than the Electron DNS pinning layer.

- Phase 2: Added Browserless HTTP connector support and bounded desktop tool discovery. The existing Playwright STDIO preset remains available independently.

- Phase 2: Added Browserless HTTP to the shared transport contract.

- Phase 4: Added the authenticated owner-scoped registry, audit, encrypted job payload schema, atomic job claim, default chat-thread backfill and Realtime publication migration.

- Phase 4: Implemented passphrase-based WebCrypto AES-GCM for registry credentials and queued arguments, Supabase job claiming and audit uploads with metadata-only summaries.

- Phase 3: Implemented the five-tab Automation Center for desktop and mobile, including profile management, test runner, approval visibility, cancellation, audit filtering and queue controls.

- Phase 3: Replaced the previous inline MCP manager with the new Automation Center while preserving desktop model, workspace and non-MCP permission settings.

- Phase 2: Added a fixed-argument Python Crawl4AI bridge with package detection, bounded Markdown output and cancellation.

- Phase 2: Factored public-address resolution for reuse by connector URL checks.

- Phase 2: Connected the Crawl4AI bridge and enabled a URL-only, approval-gated Playwright fallback when Browserless is offline before dispatch.

- Phase 2: Added the Crawl4AI transport and Playwright fallback status types.

- Phase 3: Automation Center now displays the standby Browserless state with Playwright fallback when available.

- Phase 2: Exposed available Playwright fallback tools to the desktop agent.

- Phase 2: Retained fallback status in the agent-facing MCP discovery type.

- Phase 4: Added user-scoped offline conversation storage and idempotent outbox replay. Chat reads the default thread with a legacy-schema fallback.

- Phase 4: Connected app chat to per-account local history, stable message IDs, online outbox retries and default-thread Realtime updates.

- Phase 4: Added the optional Redis queue adapter with REDIS_URL support, encrypted desktop settings and payloads, DNS/TLS address validation and atomic claim.

- Phase 4: Wired Redis through guarded IPC with the same main-process risk approval used by direct MCP calls.

- Phase 4: Exposed Redis configuration, status and job operations in the trusted preload API.

- Phase 4: Added Redis queue contracts for the renderer.

- Phase 4: Added Redis configuration, standby status and queue execution to the Automation Center. Unavailable persistent queues fall back to memory only before delivery is attempted.

- Phase 4: Made Redis device namespaces durable for environment-configured queues and respected explicit disconnect preferences.

- Phase 2: Added an operator-selected workflow engine in the existing Workflows view. The built-in engine remains the default.

- Phase 2: Routed explicitly selected workflow connectors through MCP approval and used the existing runner when the selected connector is offline at preflight.

- Phase 4: Installed and locked redis 6.4.0 using the repository release workflow's existing legacy peer resolution. No other dependency versions changed.

- Phases 2?3: Added recurring health checks for HTTP connectors, bounded SSE handshakes, one-minute desktop approval expiry and persistent metadata-only execution history.

- Phase 3: Native MCP confirmation dialogs now dismiss on timeout or cancellation.

- Phase 2: Bounded connector DNS and response-header waits and closed HTTP responses when a stream is cancelled.

- Phase 2: Prevented late local-engine launches after Electron starts shutting down.

- Phase 3: Added individually configurable low and medium MCP approval preferences and retained legacy preference compatibility.

- Phase 3: Required native consent to enable low or medium MCP auto-approval and applied those settings only at their matching risk level.

- Phase 3: Classified known read-only Memory tools as low and Fetch as medium. Unrecognized tools remain high and command-class tools are critical.

- Phase 3: Added typed per-risk preferences for MCP.

- Phase 3: Moved MCP-specific approval preferences into the Approval Center and kept existing system categories in desktop settings.

- Phase 3: Replaced the combined toggle with separate low-risk and medium-risk controls in Approval Center.

- Phase 4: Encrypted full registered endpoint URLs alongside API headers to protect routes containing credential-like path segments.

- Phase 4: Tightened SQL schema checks for encrypted profile and job envelopes and excluded plaintext endpoint fields from registration metadata.

- Phase 4: Exposed the Automation Center from the AI Core views module for a session-lifetime background worker.

- Phase 4: Kept the queue, running jobs and mobile connection state mounted across app navigation, scoped to the signed-in session.

- Phase 4: Added an opt-in queue worker that processes available jobs while MIKI is open and still uses per-call operator approval.

- Phase 2: Managed Node-RED stores flows under the app user-data directory and binds its editor to loopback.

- Step 0 retry: Crawl4AI 0.9.7 installed and completed browser/database setup. Node-RED 5.0.12 and n8n 2.50.20 installed globally and their CLIs report the expected versions.
- Phase 5: All 203 existing tests passed outside the restricted Windows sandbox. The sandbox run failed during tsx startup with uv_os_get_passwd ENOMEM.
- Phase 5: Loopback integration smoke passed both MCP HTTP transports, webhooks, offline status, address rejection, high-risk approval, cancellation, private headers and persistent audit metadata.

- Phase 4: Enabled encrypted STDIO registration sync and explicit cloud profile deletion. Imported profiles are always disabled.

- Phases 2 and 4: Added mobile reconnect backoff and cloud import/export controls for supported desktop and mobile profiles.

- Phase 2: Bounded mobile MCP handshakes even when a legacy SSE stream opens without advertising a message endpoint.

- Phase 5: Decoupled MCP client loading from the initial AI Core module for a smaller app startup bundle.

- Phase 5: Lazy-loaded the Automation Center on first AI Core visit and preserved the session worker after navigation.

- Phase 4: Bound encrypted Redis job arguments to their account, job ID, connector and tool metadata.

- Phase 4: Kept conversation writes nonblocking when browser storage and the fallback network write are both unavailable.

- Phase 5: The PostgreSQL smoke detected a Windows UTF-8 BOM on the migration. Removed it so SQL clients can parse the file.

- Phase 2: Pointed the n8n preset at its documented instance-level MCP route and added a separate editable legacy MCP Server Trigger preset.

### Phase 5 verification and release status

- Verified successful managed launches and loopback health on n8n :5678 and Node-RED :1880, plus a live Markdown response from the Crawl4AI bridge.
- Applied migration 005 to local PostgreSQL and verified chat backfill and mirroring, account isolation, and single-claim queue behavior. Production Supabase migration and Realtime delivery still require deployment verification.
- All 203 existing tests, TypeScript lint, Electron and worker syntax checks, Vite production bundling to a temporary directory, and git diff checks passed. The Automation Center loads as a separate renderer bundle.
- Redis standby was verified with no Redis server configured. Live Redis, live Browserless, Android device networking and release artifacts remain to be verified. Android remote MCP uses public HTTPS and WebView CORS/network policy. Electron additionally pins validated DNS answers. Browserless was implemented through its HTTP API.
- The optional worker processes jobs while signed-in MIKI is open. Desktop and mobile imports start disabled. Pending jobs with an uncertain outcome require operator review rather than automatic replay.
- Origin advanced during implementation through the release workflow's v1.1.5 version commit. Integrate that release metadata before pushing the automation work.

### Release outcome

- Pushed feature commit e4df37d to origin/main. GitHub Actions run 52458084576 reserved v1.1.6 at 4c8e8f1.
- Windows build and publishing succeeded. GitHub Release v1.1.6 contains MIKI-AI-Setup-1.1.6.exe, its blockmap, checksums and update metadata.
- Capacitor's web build and sync passed in CI. Signed Android APK assembly stopped at :app:validateSigningRelease because the release keystore file was missing. The workflow obtains it from ANDROID_KEYSTORE_BASE64.
- Status: Windows release complete. The signed APK, production Supabase migration, and live remote Redis and Browserless verification remain pending.

### Signed Android release automation

- The v1.1.6 Android job reached `:app:validateSigningRelease` without a keystore. CI now decodes the configured keystore or generates a private PKCS12 signing key for the current runner. Configure the persistent `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD` and `ANDROID_KEY_ALIAS` secrets for in-place updates across releases. Supply `ANDROID_KEY_PASSWORD` when it differs from the store password.
- Android CI passes the Supabase settings and the Cloudflare Worker URL into Vite before Capacitor sync. The requested `mrmunna.workers.dev` hostname is the default. CI uses the existing `mavxon.workers.dev` Worker if the default hostname cannot resolve. The existing Worker's `/health` endpoint returned `ok: true`.
- CI verifies the APK with `apksigner`, stages `MIKI-AI-Android-v<version>.apk` with its checksum, and waits for both the Windows and Android jobs before publishing their assets and the update manifest to one GitHub Release.
- TypeScript lint, all 203 existing tests, release YAML parsing and Bash syntax checks passed locally.
- GitHub Actions run 52461646078 succeeded and published v1.1.7 with `MIKI-AI-Android-v1.1.7.apk` and `MIKI-AI-Setup-1.1.7.exe` on the same release. The released APK passed independent signature verification, and its SHA-256, size, package ID and version matched the published metadata. Both keystore preparation paths were validated locally with `keytool`.
- GitHub lists both Supabase configuration secrets. The downloaded APK contains the Cloudflare and Supabase endpoints, Supabase Auth settings returned HTTP 200, and the Worker accepted the Android WebView CORS preflight. End-to-end sign-in and PC control on a physical device remain unverified.
