# wiki-agents

wiki-agents is a local-first app for working with an Obsidian vault and your
installed OpenCode, Claude Code, and Codex agents. Browse, search, and edit notes
alongside conversations, then review and undo agents' changes to notes.

- [Threads](#threads) support drafts, conversation compaction, handoffs, and delegation.
- [Projects](#projects) bring working directories, git worktrees, diff review,
  commits, and pushes into the app.
- [MCP servers](#mcp-servers) connect agents to external tools, including a
  Playwright browser with project test sign-ins.
- [Schedules and the inbox](#schedules-and-the-inbox) bring reminders, scheduled
  agent runs, and requests for your input together, with optional Web Push.

Design and plans live in the vault: `1-Active/Wiki-LLM-Agents-App/` (README,
Architecture, Implementation Plan, Code Organisation, OpenCode Integration). The UI
mockup is in `design/`.

## Commands

All commands run through the Nix dev shell; there is no global Node.

| Command | What it does |
|---|---|
| `nix run .#dev` | Server (watch mode, port 4317) and Vite (port 5173) together; open http://127.0.0.1:5173. The server always uses `127.0.0.1:4317`, `.data/` (or `WIKI_AGENTS_DEV_DATA_DIR`) and this checkout's migrations, even when the shell exports an installed service's `WIKI_AGENTS_*` settings |
| `nix develop -c npm test` | All tests, including the UI flows |
| `nix develop -c npm run test:e2e -w @wiki-agents/web` | UI flows only (Playwright, desktop and phone widths) |
| `nix develop -c npm run check` | Comment and Effect IO lints, then type checks (tsc, svelte-check) |
| `nix develop -c npm run build` | Build contracts, server, and web app |
| `nix build` | Package to `result/bin/wiki-agents` |
| `nix develop -c npm run db:generate -w @wiki-agents/server` | Generate a Drizzle migration after changing a `table.ts` |

Run `nix run .#ci` locally to check whitespace, reinstall dependencies from the lockfile
with `npm ci`, and run the tests, type checks and build. GitHub Actions runs the same
Nix app on pull requests and pushes to `main`. Use `nix run .#ci -- <base-ref>`
to check whitespace in a branch's changes against a specific base.

`npm run check` includes the source comment lint. It checks TypeScript, JavaScript,
Svelte, CSS, HTML, SVG, Nix, and SQL. The design export, build output, and Drizzle's
statement-breakpoint directives are outside the rule. Existing comments use a
per-file fingerprint baseline. After removals, run
`nix develop -c npm run lint:comments -- --prune` and include the baseline reductions.
Use the shared `delete-comment` skill for cleanup batches and [the ADRs](docs/adr/) for decisions moved out of source.

### UI tests

- **Flows** (`apps/web/e2e/`, Playwright): key flows at 1440px and 390px through the
  real app: the server from source serving a fresh web build, on a random port, with a
  temporary vault, data and config folder (never 4317 or `.data/`). OpenCode, Claude
  Code and Codex point at missing binaries, and `WIKI_AGENTS_TEST_HOOKS=true` adds the
  replay provider (see Threads), so turns cost nothing. Failures keep a trace in
  `apps/web/test-results/` (`npx playwright show-trace <trace.zip>`).
- **Stores** (`*.browser.test.ts`, Vitest browser mode): stateful stores in a real
  Chromium, with the API and event streams stood in for, so a test decides when
  answers arrive. Pure logic stays in plain `*.test.ts`.
- The browsers come from Nix (`playwright-driver.browsers`, set in the dev shell).
  `@playwright/test` and `playwright` must be the same version as nixpkgs'
  `playwright-driver`; the Playwright config stops with a message when they differ.
  After a nixpkgs update, pin both to the new version and update `npmDepsHash`.

## Skills

Open **Skills** beside **Agents** to choose a host-local library and preview install paths. Use the app-managed library under the configured wiki-agents config directory, or point the app at an existing checkout or synced folder. Add the shared OpenCode and Codex destination, the Claude Code destination, or an absolute host path of your own.

The catalog discovers skill bundles in group folders and shows their library-relative paths. Search by name or description, create from the template, or import a local folder with a root `SKILL.md`. The editor checks for changes on disk before saving. Review the destination and bundle changes before installing, updating, removing or rolling back. Removal keeps the library copy, and installation preserves supporting files and executable bits. Installed scripts are copied as files.

Open a fresh provider session after installation to discover the skill. Keep one wiki-agents server per install destination. [Local install state](docs/adr/0008-local-skill-install-state.md)

## Vaults

**Settings › Appearance** lets you choose a theme and fonts for this device.
Where the browser supports local font discovery, you can pick from installed
fonts or enter a font name manually.

Register a vault on the settings screen (⚙ in the vault pane; it also lists the
providers, whether each is installed, signed in, and its version), with
`POST /api/vaults {"rootPath": "..."}`, or at startup with `--vault <path>` (repeatable;
registering is idempotent). In development, work on a copy so the real vault stays
untouched:

```bash
rsync -a --exclude .git ~/Documents/obsidian-vault/ .data/vault/
nix develop -c npm run dev -w @wiki-agents/server -- --vault ../../.data/vault
```

Each vault is indexed into SQLite (files, notes, links, full-text search) when it is
registered and at every start, and a watcher keeps the index current; the open note,
the tree, and backlinks update live over the tab's event stream (the `vault` topic, see Threads). The index can always
be rebuilt from disk: `POST /api/vaults/:id/rebuild-index`.

Fenced `mermaid` blocks render as diagrams in the note reading view. Expand
**Diagram source** to see the Markdown code; invalid diagrams show their source
and an error without interrupting the rest of the note.

### Editing

**Edit** in a note's header (⌘E / Ctrl E toggles; the URL gets `&edit`) opens its
markdown in CodeMirror 6: markdown and YAML frontmatter highlighting, undo, search
(⌘F), and line endings kept as the file has them. CodeMirror loads only when you
first edit.

- **Saves** when typing pauses for a second, on leaving the editor or the note,
  when the tab is hidden, and on ⌘S. The status above the editor says Unsaved,
  Saving…, Saved, or why a save failed (with Retry; a failed save doesn't retry by
  itself). Leaving the page with unsaved text asks first.
- **Hash-checked:** `GET /api/vaults/:id/note/source?path=` returns the markdown and
  the SHA-256 of its bytes; `PUT /api/vaults/:id/note/source {"path", "content",
  "baseHash"}` writes only if the file still has that hash (`baseHash: null` creates a
  note that mustn't exist), else 409 and nothing is written. The write is atomic (a
  hidden temporary file renamed over the note, keeping its permissions), the note is
  indexed before the answer, and your saves aren't recorded as changes of an agent
  turn running in the vault.
- **Changed on disk** (Obsidian, Syncthing, an agent): with nothing unsaved the editor
  takes the new version. With unsaved text it stops saving and shows the conflict in
  place, red on disk and green yours, with **Keep mine** / **Use disk** on each
  change, then **Save this version** (saved over the disk version) or **Use the
  disk version**. A note deleted meanwhile can be saved again. An editor with
  unsaved work or a conflict stays in memory, so going back to the note finds it.
- **Wikilinks:** typing `[[` (or `![[`) and a few letters lists notes and files from
  the index (the quick switcher's match); Enter writes the shortest unambiguous
  target, as Obsidian does, and the closing `]]`.
- **Images:** paste or drop an image, or use **Image** (the photo library or camera
  on a phone), and it is added to `assets/` and linked where the cursor was
  (`![[Pasted image 20261113101500.png]]`, named by time as Obsidian does; dropped and
  chosen files keep their names). `POST /api/vaults/:id/assets?name=` with the bytes
  as the body takes PNG, JPEG, GIF, WebP, AVIF and BMP up to 20 MB (not SVG, which
  can carry scripts), never replaces a file (`name 1.png`, `name 2.png`…), and
  indexes it before answering.
- **New note** (**+** in the vault pane): a title, a folder (the open note's by
  default) and a template. Templates are the notes in the vault's **template
  folder**, set per vault in Settings (`PATCH /api/vaults/:id {"templateFolder"}`);
  `{{title}}`, `{{date}}`, `{{time}}`, `{{date:dddd D MMMM}}` and `{{time:h:mm a}}`
  are filled in with moment.js formats, as Obsidian's core Templates plugin does.
  The note opens in the editor; a name that's taken offers the existing note.
- **Delete** (in the note header) moves the note to `.trash/` at the top of the vault,
  as Obsidian's "Move to Obsidian trash" does, so it can be got back (`Coffee 1.md`
  when the trash already has one). The dialog says how many notes link to it. Text
  still being typed is saved first, so it goes to the trash too. `DELETE
  /api/vaults/:id/note?path=&hash=` is hash-checked like saves (409 if the note
  changed since you looked), unindexes the note before answering, and isn't recorded
  against a running agent turn.
- **Tags pane** (the vault pane's **Tags**, on desktop and in the phone drawer):
  frontmatter tags nested by `/`, each counting its notes plus those of the tags
  under it; a filter box, and folding. A tag opens search filtered to it.
- Phones get 16px text (no zoom on focus), sentence capitals and spelling.

### Search

When both Home Manager modules are imported and enabled, wiki-agents automatically
uses the local rag-ai port and registers its document directory as a vault:

```nix
services.wiki-agents.enable = true;
services.rag-ai = {
  enable = true;
  docsDir = "/home/alexbn/Documents/obsidian-vault";
};
```

Both services join `wiki-agents.target` by default. To keep local rag-ai running
without hybrid search in wiki-agents, set `services.wiki-agents.ragAi.enable = false`.

For a separately hosted instance, set `services.wiki-agents.ragAi.enable = true`
and `services.wiki-agents.ragAi.url`. The first configured vault is used by default
when the local rag-ai module is disabled. Set `services.wiki-agents.ragAi.vaultRoot`
to select a different vault.

Without Home Manager, set `WIKI_AGENTS_RAG_AI_URL` to the service base URL and
`WIKI_AGENTS_RAG_AI_VAULT_ROOT` to the absolute root of the registered vault that
rag-ai indexes. Queries fall back to SQLite keyword search when retrieval fails.
Other vaults, quoted queries, tag-only queries and agents scoped to multiple
folders use keyword search. Configure the embedding provider in rag-ai.

- **Quick switcher** (⌘K / Ctrl K, or the header box): fuzzy match on note titles
  and paths (`GET /api/vaults/:id/quick-switch?q=`). With nothing typed it lists
  pinned and recent notes; ⌘↵ sends the text to full-text search.
- **Full-text search** (⌘⇧F / Ctrl Shift F; the sidebar's Search tab on desktop,
  the Search tab on phone): `GET /api/vaults/:id/search?q=&tags=a,b`, over FTS5 with
  bm25 ranking (title, then tags, then body). Words match by prefix, `"quoted
  phrases"` exactly; nothing else is query syntax. Tag filters include child tags
  (`project` matches `project/app`). Snippets are sent as text parts, never HTML.
- **Pins** are stored on the server (`/api/vaults/:id/pins`), so every device sees
  them; **recent notes** are kept per device in `localStorage`. The note's
  **Outline** lists its headings.

### Vault write tools

Agents can use `vault_create_note { path, content }` for an absent Markdown note,
and `vault_edit_note { path, content, baseHash }` to replace a note after a complete
`vault_read_note` in the current turn. A heading-only or truncated read cannot
prepare a replacement. Reads keep 16,000 characters by default; `full: true`
reads up to 1,000,000 characters for editing larger notes.

Both tools check the current agent's create/edit autonomy and vault/folder scope.
When approval is needed, the conversation shows the exact proposed diff. Denial,
turn interruption, create collisions and stale hashes leave the note intact.
Instruction files (`AGENTS.md`, `CLAUDE.md`), hidden paths and symlinks outside the
vault are protected. Successful writes return the path and SHA-256, refresh the
index, and appear in the calling turn's changes with review and version-checked
undo. Agents maintain reciprocal links, `index.md` and `log.md` with separate
writes; there is no multi-note transaction. The free replay prompt `vaulttools`
exercises create → read → edit through the real MCP endpoint.

### Threads

The right-hand pane (the Chat tab on phone) holds the vault's agent threads.
Unsent message text autosaves after a pause in typing and flushes on page exit.
Drafts are stored per thread in SQLite, so they survive navigation, refreshes
and server restarts, and are available when you open that thread on another device. An older tab cannot overwrite a newer draft from another device. Save errors
appear below the composer with Retry; a successfully accepted message clears its
matching draft. This saves message text only; note context and file selections
remain specific to the current composer.

The project overview's **New thread here** and the threads tab's **New thread**
use the same form: provider, agent, model (when supported), and an optional worktree
with an editable branch name for eligible projects. Provider choice is remembered
on this device; explicit model choices are kept per provider while the app is open.
**Default model (agent or provider)** keeps the existing defaults. Choosing an agent
resets the explicit model and selects its provider when configured. Worktree starts
off and resets after a successful creation or project change. Errors stay beside
the form so you can correct a choice and retry.

**Conversation context.** When the provider reports context usage, the thread
shows how much of its context window is in use and records compaction in the
timeline. **Compact** asks OpenCode, Claude Code, or Codex to summarise the
conversation in its current provider session. OpenCode also shows the routed
model when a service such as Copilot Auto reports one.

**Continue in a new thread** starts a fresh provider session with the same agent,
provider, and model. Write a handoff or ask the agent to draft one in the source
thread, then edit it before creating the new thread. The handoff waits in the new
composer for you to send, and both threads link to each other. For a project you
can use its main directory, share the source thread's existing worktree, or
create a clean worktree from HEAD when available.

Available providers:

- **OpenCode** (the default): your installed `opencode` 2.2.x, 2.3.x, 2.4.x or 2.5.x, with your own login and
  config. The app runs one `opencode serve` on a free localhost port with a generated
  password, started with the first thread that needs it and stopped 5 minutes after
  the last one closes (and with the app). Each thread is an OpenCode session in the
  vault's folder; the thread keeps its session id, so a later message, even after a
  restart, continues the same conversation. Pick the thread's model in its header
  (`GET /api/threads/:id/models`, `PUT /api/threads/:id/model`).
  **Approvals are real:** what OpenCode may do unasked is the thread's agent's
  autonomy (without an agent: read, and ask before editing or creating a file, a
  command, or the web); anything outside the vault's folder and any tool the app
  doesn't know always asks, and approving changes the files. The app answers `once`, never `always` (OpenCode would remember
  that for every thread in the folder). A denial tells the agent why, and it carries
  on. Develop against a copy of the vault (below).
  `GET /api/providers/opencode/status` checks it is installed, a supported version,
  and starts, without opening a session.
  The app passes OpenCode a generated password in `OPENCODE_PASSWORD`. A sandbox
  that drops it (landrun passes only the variables it is given) is fine: OpenCode
  then prints a password of its own, and the app uses that. The sandbox has to let
  OpenCode listen on localhost and write in the vault.
  If OpenCode crashes or is killed, the running turn fails with a reason (its pending
  approvals and questions go with it), and the next message starts a new OpenCode
  and continues the same session. Threads run turns at the same time, each in its
  own session on the one server.
- **Claude Code**: your installed `claude` 2.1.x, with your own login, settings,
  skills, MCP servers and `CLAUDE.md`/`AGENTS.md`, run through the Claude Agent SDK
  (`@anthropic-ai/claude-agent-sdk`, pinned to the version that matches 2.1.316). Each
  thread is one Claude Code session in its working folder, with an id the app chooses;
  one `claude` process serves it while the thread is open (closed 5 minutes after it
  goes idle, and with the app), and a later message, even after a restart, resumes the
  session. Pick the model in the thread's header (Claude Code's own list: `default`,
  `opus`, `sonnet`, `haiku`...).
  **Approvals:** an app hook answers every tool call from the agent's autonomy, ahead
  of Claude Code's own rules and your settings' allow rules; "ask" becomes an approval
  (edits show their diff), and `AskUserQuestion` becomes a question. `Write` to a file
  that doesn't exist yet is *create*, anything else *edit*. Files outside the working
  folders always ask. Claude Code has no Glob or Grep: it lists and searches files with
  shell commands, so while commands ask, the hook leaves commands to Claude Code, which
  runs the ones it judges read-only (`ls`, `find`, `grep`...) without asking.
  Usage is reported per turn; cost only when you pay per token (an API key), not on a
  claude.ai plan. The vault tools' token goes to Claude Code over its control channel,
  never on its command line. Stop asks Claude Code to stop and waits up to 5 s for it
  to confirm, otherwise closes the process (the next message resumes the session); a
  crash fails the turn with the reason and the next message starts a new process. A
  running Claude Code turn can't survive an app restart (it is a child process), so it
  is closed as interrupted. Stopping the app with an open Claude Code session takes a
  few seconds: the SDK gives `claude` 2 s to exit before it sends SIGTERM.
- **Codex**: your installed `codex` (0.166 or later), with your own login,
  `~/.codex/config.toml`, skills and MCP servers, run through `codex app-server`
  (JSON-RPC over stdio, as Codex's IDE extension uses it). Each thread is a Codex
  thread in its working folder; one `codex app-server` serves it while the thread is
  open (closed 5 minutes after it goes idle, and with the app), and a later message,
  even after a restart, resumes the thread. Pick the model in the thread's header
  (Codex's own list, without its hidden models).
  **Approvals:** every thread runs in Codex's read-only sandbox with the `on-request`
  approval policy. Commands run inside the sandbox without asking and can read files
  permitted by the profile. When protected paths are configured, network and local socket access
  require command autonomy set to `allow`. A patch or a command that needs more
  than the sandbox comes to the app, which answers from the agent's autonomy or
  asks you (patches show their diff). A patch that adds a file that doesn't exist yet
  is *create*, anything else *edit*; a patch touching several files takes the
  strictest of them, and files outside the working folders always ask. Codex's web
  search can't ask first, so it is on only when the agent allows the web. Approving
  answers `accept` for that one call, never "for the session". Questions come from
  Codex's `request_user_input` tool (turned on in default mode with
  `features.default_mode_request_user_input`).
  The rules and the agent's instructions are Codex's developer instructions; Codex
  reads `AGENTS.md` itself (in the folder, and above it up to its git repository), so
  that isn't sent. Both are fixed when a Codex thread starts or resumes, so a change
  to them, or a renewed vault-tools token, restarts the app-server and resumes the
  thread before the next turn. The vault tools are an MCP server (`wiki_agents`) in
  the thread's config with `bearer_token_env_var`: the token is only in the
  app-server's environment, never on its command line or in Codex's config.
  Usage is reported per turn, without a cost. Stop asks Codex to stop the turn and
  waits up to 5 s for it to confirm, otherwise closes the app-server (the next message
  resumes the thread); a crash fails the turn with the reason. A running Codex turn
  can't survive an app restart, so it is closed as interrupted.
- **Replay** is for tests only: the integration tests use it, and the server adds it
  only with `WIKI_AGENTS_TEST_HOOKS=true` (the Playwright flows). It plays recorded
  turns and spends no tokens; the message picks the
  recording by keyword (`providers/replay/transcripts.ts`): *edit* proposes an edit
  to `Replay note.md` in the thread's folder and, once you apply it, really appends a
  line (creating the note if needed), so change review and undo can be tried for free;
  *question* (or *ask*) asks a question, *plan* reports a plan step by step and then
  asks where to file the result, *long* streams slowly (for trying Stop and
  reloads), *fail* fails, and anything else gives a plain answer.
- A thread whose provider the app no longer runs (a replay thread from before replay
  became test-only, say) can still be read and marked done; a new message fails its
  turn saying the provider isn't available.

- `POST /api/vaults/:id/threads` creates a thread; `POST /api/threads/:id/messages`
  starts a turn (409 while one runs); `POST /api/threads/:id/interrupt` stops it;
  `POST /api/threads/:id/requests/:requestId` answers an approval or question.
- **Mark done** (in the thread's header) moves an idle thread to the collapsed
  **done** group at the bottom of the list (`POST /api/threads/:id/done`; 409 while a
  turn runs or waits for you). **Reopen** moves it back (`POST /api/threads/:id/reopen`),
  and so does sending it a message.
- **Plans**: when the agent keeps a plan (Claude Code's `TodoWrite`, OpenCode's
  `todowrite`, Codex's plan updates) the turn shows it as a checklist instead of a
  tool call, updated in place (`plan.updated` events; the latest is kept in
  `turns.plan`). The thread list shows the running turn's progress (`2/5`); without a
  plan there is only the working indicator. As of 2026-11-14 only OpenCode sends
  plans, and only with `WIKI_AGENTS_OPENCODE_TODO=true`: Claude Code 2.1.321 has no
  todo tool in SDK mode, and Codex 0.167.1 has no `update_plan`.
- **Running** (`/inbox/running`, a tab next to the inbox)
  lists every thread in every vault and project that is waiting for you, working (with
  its plan progress and current step), or stopped: its last turn failed, or ended
  without you pressing Stop (a restart, the provider giving up), with the reason.
  Stopped threads stay until you send them a message or **Mark done**, for at most a
  week. `GET /api/active-threads` lists them; the `all-threads` topic on the event
  stream keeps the page current (the per-vault list follows `vault-threads`). The Running
  tab shows its count when there are active or stopped threads.
  There is no task queue: a background task is a thread, and threads for the same
  agent run side by side.
- Each thread has a **ThreadActor** (`features/threads/thread-actor.ts`): one mailbox
  and one fiber, so sends, interrupts, answers, and provider events never race. It
  writes to SQLite before it publishes, and rebuilds its state from SQLite.
- Event streams end when the server starts shutting down (browsers reconnect and
  resume), so a restart doesn't wait for them.
- **One event stream per tab.** `GET /events` starts with a connection id; each store
  follows a topic on it with `POST /api/events/:connectionId/subscriptions
  {"subscriptionId", "topic"}` and stops with `DELETE …/subscriptions/:subscriptionId`.
  Topics: `inbox`, `all-threads`, `vault` and `vault-threads` (with `vaultId`), and
  `thread` (with `threadId` and `after`). Each message is wrapped as
  `{"type": "message", "subscriptionId", "message"}`, with the topic's own message
  inside. Over HTTP/1.1 browsers allow six connections per host across all tabs, and a
  stream per store (up to five per tab) left a second tab hanging
  (`apps/web/e2e/connection-cap.spec.ts`). The client side is `apps/web/src/lib/api/sse.ts`;
  a reconnect gets a new connection id and subscribes everything again.
- The `thread` topic sends the thread's stored events after `after`, then live ones;
  after a reconnect the client subscribes with the last seq it has, so a reload or a
  dropped connection mid-turn misses nothing and repeats nothing. `GET /events` is the
  only event stream; the older single-topic ones were removed (any other path under
  `/events` is a 404). To watch a topic with curl, open `/events`, then POST a
  subscription with the connection id it sends first.
- The web app follows `inbox` and `all-threads` on every page, so the header shows
  the unread count and, while threads are at work, a running indicator (how many are
  working, or how many wait for you) that links to the Running tab.
- At startup the server wakes threads left mid-turn: a turn that never reached the
  provider is started, one waiting on an approval or question stays answerable
  (replay), and one that was streaming is closed as interrupted. OpenCode can't
  resume: its server stops with the app and cancels the turn and its pending
  approvals, so an OpenCode turn cut off by a restart is closed as interrupted.

#### Subagents and manager threads

OpenCode, Claude Code, and Codex subagents appear in the conversation with their
status and latest reports. Background subagents can keep a thread visible in
**Running** after the main turn finishes. Approvals and questions identify the
subagent when available, and Codex subagent questions go to you. Use
**Stop the subagents** when only the subagents are still working.

An agent with `autonomy.threads` set to `ask` or `allow` can manage child app
threads. Its MCP tools are `thread_create`, `thread_list`, `thread_read`,
`thread_send`, `thread_workers`, and `thread_worker_models`. Discovery shows eligible workers and their models.
In the agent editor, **Restrict child thread workers** limits other agents the manager can select.
An empty list permits self-delegation, while leaving the restriction off permits any configured agent.
Creating a child or sending it a follow-up follows that
autonomy setting. A child inherits the manager's workspace, including its
worktree, and uses the manager's provider and model by default. The manager can
select a different agent, provider, or model when creating the child. When the
manager selects a different provider and leaves the model blank, the worker uses
its applicable agent or provider default. Marking a manager done also marks its
children done once the whole family is idle. Children have their own
conversation, approvals, and status, and link back to the manager. Find them below
their manager in the thread list or in **Running** while active or waiting.
Finished turns report back in the manager's **Child thread results** card,
and the manager can use those results in a follow-up turn. Child threads
cannot start their own child app threads.

### Vault context and MCP

Each thread gets authenticated vault tools at `/mcp`, registered with OpenCode for
its vault directory. Tokens expire after four hours, renew before the next turn
when half their lifetime remains, and are revoked when the actor closes. Failed
registration shows a notice to the user and agent; the turn can continue.

Tools: `vault_search`, `vault_read_note` (optionally one heading), `vault_note_info`,
`vault_backlinks`, `vault_resolve_link`, `vault_related`, `vault_open_note`,
`vault_recent_changes`, and `vault_status`, plus the schedule tools (see Schedules and
the inbox). Arguments are strict. Search is FTS5
only and says so; limits and truncation are reported. Search hops and Related notes
share graph ranking (direct links, Adamic-Adar shared neighbours, tags, folder).

The composer accepts `@Folder/Note.md` references, separated by semicolons, with
matching note suggestions. Include open note or select text in the note and choose
Include selection. Start a thread directly from a note or inbox item. Supplied
content and MCP reads store a SHA-256 version with the turn; context is capped at
16,000 characters per note and ten supplied notes per message. A stale selection
is refused rather than silently including different text. Thread context links
back to notes, and notes list the threads using them.

Replies cite `[[Folder/Note#Heading]]`, displayed as numbered links. Unresolved
citations stay visible. Citations are recorded separately from supplied/retrieved
context: they do not establish that the provider read that file version. File reads
through other provider tools are not tracked. Live `vault_open_note` events open
the note; replaying stored history never navigates the reader.

The composer's attachment control adds images and other files. Which files
can be sent depends on the selected provider. The composer reports any
attachment it cannot send.

Search evaluation fixtures and fixed relevance judgements live in
`apps/server/tests/fixtures/search-eval/`. Run the evaluation against the real HTTP
app with `nix develop -c npm test -w @wiki-agents/server -- search-eval`.
Save as note is still to do.

### Projects

**Projects** in the header opens `/projects`: the projects, each with its working
directories, shared vault, threads and changed files, and a form to register one
(an existing folder or a new empty one as the main directory, more directories,
and an optional existing notes folder inside the shared vault). Each project has
three views, switched with **Overview | Threads | Diff**: the overview (the default,
`/projects/<id>`), and the project's threads with the open one in the middle and
the project beside it (`/projects/<id>/threads`), where **New thread here** and
**Open** go, and the diff from git for review (`/projects/<id>/diff`, below). The
Projects page shows only project threads; threads without a
project are in the wiki, whose **Threads in** select switches between all of the
vault's threads and one project's. The shared vault is the
vault registered first; several vaults per project, and a vault picker, are deferred.
`/`, `/home` and the home folder itself are refused as working directories.

The overview’s registration sidebar starts collapsed when any projects exist.
**Register project** in the left sidebar opens it and focuses Name; **Collapse
registration** hides it without clearing an unfinished form. With no projects, it
starts open. Registering a project closes it again.

Projects with recent thread activity appear first. A project's threads use its
main directory by default and keep their project across restarts. They reach
the shared vault through their vault tools (MCP), supplied notes and the rules. The threads pane remembers the open thread separately for each
project. With a vault open that the selected project doesn't use, all of that
vault's threads show.

- `POST /api/projects {name, workingDirectories, notesFolder?, createDirectories?}`
  registers a project, checking everything before creating any folder;
  `GET /api/projects` lists projects, archived ones included (`archivedAt`).
- **Add directory…** in the overview's working directories (`POST
  /api/projects/:id/working-directories {"path"}`) adds an existing folder, with
  the same checks as registration. A folder inside or around another working
  directory is refused. **Remove** (`DELETE …/working-directories?path=`) detaches
  any directory except the main one and leaves its files on disk. Running threads
  gain or lose access from their next turn; a turn already running keeps what it
  started with. An added folder's existing files aren't reported as changed, and a
  removed one's aren't reported as deleted. Removing a folder clears its ignored
  files. [Editing working directories](docs/adr/0013-edit-project-working-directories.md)
- `POST /api/projects/:id/archive` (**Archive** on the project) moves a project out of
  the project switchers into the list's **archived** group and refuses new threads
  in it; its threads and changed-file baseline are kept.
  `POST /api/projects/:id/restore` (**Restore project**) makes it active again.
- `POST /api/vaults/:id/threads` accepts `projectId`.
  `GET /api/vaults/:id/threads?projectId=…` lists that project's threads,
  `?projectId=none` the vault's own; without it, every thread in the vault.
- `GET /api/projects/:id/changes` (shown on the project, **Rescan**) compares every working
  directory with the baseline: the files when the project was registered or last
  marked reviewed (`POST /api/projects/:id/changes/review`, **Mark all
  reviewed**). It reports created, modified and deleted files, including changes
  made outside the app, without saying who made them. Symlinks, version-control
  metadata and dependency/build/cache folders (`node_modules`, `dist`, `target`,
  `.venv`, Nix's `result`...) are left out, and inside a git repository so is
  everything `.gitignore` excludes (nested repositories use their own). A rescan
  reads only files whose size or modification time changed, so large repositories
  stay quick (200,000 files: about 5 s to register, 2 s to rescan). A folder that
  has gone or moved fails the scan (409) rather than reporting every file as
  deleted.
- In OpenCode project sessions, everything inside the project follows the agent's
  autonomy, as for vault threads: an agent allowed to edit edits without asking.
  When OpenCode asks to reach outside the main directory, the app allows the
  project's other working directories and the shared vault itself (resolving
  symlinks) and asks you about anywhere else. Shell commands follow command
  autonomy; this is a permission boundary, not an OS sandbox.
- **Worktrees** are opt-in when starting a thread in an eligible git project.
  Choose a branch name to start on a separate checkout from HEAD. Review its
  changes in the project's Diff view. Finished worktrees appear in a collapsed
  **done** group. Marking a thread done offers to remove its worktree. Removal
  requires a clean worktree and no busy thread sharing it. **Delete branch…**
  appears beside **Branch kept** in the project's done worktrees and the thread's
  worktree details. It checks the original local branch against the remote's
  freshly fetched default branch (`origin/main` for this app's repository).
  Confirmation deletes the local branch if Git verifies its ancestry and the
  branch is unused. The remote branch, removed-worktree history, and thread link
  stay. Squash merges and older removals without branch identity evidence can
  block cleanup.
- **Diff** (`/projects/<id>/diff`, also **Review the diff** under changed files)
  shows each working directory's changes from git, compared with `HEAD`: staged and
  unstaged together, untracked (not ignored) files as new, renames detected, binary
  files listed without a diff. `GET /api/projects/:id/diff` cuts each file's diff
  (1,500 lines / 120 KB; files past 4 MB of diffs in total come without theirs);
  **Show the whole diff** asks `GET /api/projects/:id/diff/file?directory=…&path=…`
  (20,000 lines / 2 MB, only inside a working directory).
  A folder outside git lists its changed files (against the baseline) with no diff.
  Reading git uses `execFile`, `-C`, no pager, colour, external diff or textconv,
  literal pathspecs and `GIT_OPTIONAL_LOCKS=0`; the only git writes are the commit
  and push below, and worktrees, each started by you. Search with `/`, `n`/`N` (desktop). Click (tap) a line to comment,
  shift-click or tap another line for a range; comments are drafts in this
  browser (`localStorage`) until **Send to thread** posts them as one message
  (`path:line`, the quoted lines, the comment, grouped by file) to one of the
  project's open threads or a new one. The diff refreshes when one of the
  project's turns ends, and with **Refresh**. On a phone: the file list, then one
  file at a time.
- **Ignore** in a file's header sets it aside in that project's reviews (local
  config and other changes you never merge): it leaves the file list, the totals
  and search, and waits under **Ignored · n** in its folder, where it can be shown,
  reviewed, commented on and brought back with **Stop ignoring**. The list is kept
  on the server per project and working directory, by path, until you stop
  ignoring it (`POST /api/projects/:id/diff/ignored {"directory", "path"}`,
  `DELETE …/diff/ignored?directory=…&path=…`). It doesn't change git or the
  overview's changed-file list. Agents read the list with the
  `project_ignored_files` MCP tool (current at each call), and a project's
  instructions tell them to check it before staging or committing and leave those
  files out unless you name them. It is guidance: command approvals are what stop
  an agent's commit. A commit from the Diff view (below) leaves them out unless you
  tick them.
- **Commit and push** from the Diff view, per git directory (each working directory
  in git and each thread worktree). The directory's header shows the branch, its
  upstream with ahead/behind as of the last fetch (`GET /api/projects/:id/git`;
  the app never fetches) and **Push**. Each changed file has a tick box: ticked by
  default, ignored files unticked. **Commit** (`POST /api/projects/:id/git/commit
  {"directory", "head", "message", "files": [{"path", "hash"}]}`) first checks that
  `HEAD` and every ticked file are still what the review showed (`get-diff` gives
  `head` and each file's `hash`: sha256 of its executable bit and content, null when
  deleted); if anything moved, it is a 409 and the view reloads. Then it runs
  `git add` for new files and `git commit --only -F - -- <paths>`, so exactly the
  ticked paths are committed and anything else staged stays staged. A rename sends
  both paths. Hooks run; a failing hook's output is shown, nothing is committed, and
  the new files it added are unstaged again. Never `-a`, `--amend` or
  `--no-verify`. **Push** (`POST /api/projects/:id/git/push {"directory",
  "branch"}`) pushes the checked-out branch to its upstream
  (`git push <remote> refs/heads/<branch>:refs/heads/<upstream>`), never forced and
  never another branch. A branch without an upstream asks first and is pushed with
  `-u` to the same name on `remote.pushDefault`, `origin` or the only remote
  (`"setUpstream": {"remote"}`). A rejected push shows Git’s message. Pull or rebase with your Git client. Writes run in their own session (no terminal for ssh to prompt on)
  with `GIT_TERMINAL_PROMPT=0`, `SSH_ASKPASS_REQUIRE=never`, ssh in `BatchMode`
  (your `GIT_SSH_COMMAND` or `core.sshCommand` kept), and time limits (commit 5
  minutes for slow hooks, push 90 s). Push over SSH needs `SSH_AUTH_SOCK` in the
  service's environment, or a key without a passphrase.
- **Suggest message** in the commit box (`POST /api/projects/:id/git/suggest-message
  {"directory", "paths"}`) sends the ticked files' diffs from `HEAD` (300 lines /
  8 KB each, 40 KB in all; past that, file names and counts only) and the last ten
  commit subjects to one model, and puts its answer in the message box to edit, with
  who answered and the tokens and cost. **Put back yours** restores what you had
  typed. It never commits, and unticked files are never sent. The provider and
  model are set in Settings › Commit messages (`GET`/`PUT /api/commit-messages/settings`):
  by default Claude Code on Haiku when it is ready, else the first provider with its
  default model. Claude Code answers in a one-shot call: no tools, none of your
  settings, `CLAUDE.md` files or MCP servers, one step, no saved session.
  Providers without a one-shot call (OpenCode, Codex) answer in one turn of a
  throwaway session with every action denied and no vault tools. OpenCode keeps that
  session in its own history. The replay provider gives a fixed answer naming the
  first file.
- Undo code changes with your Git client; changes a project thread makes to the shared
  vault get change review (below).
- Folders are chosen with **Browse…** (project directories, the vault folder) or
  typed. A browser never gives a page a folder's real path, so the picker walks
  the server's machine through `GET /api/folders?path=…` (default: the home
  folder; dot-folders hidden). It lists folder names anywhere this user can read,
  so like the rest of the API it relies on the server listening on localhost (the
  default; mind `WIKI_AGENTS_HOST`) and checking the Origin. The notes folder
  is picked from the shared vault's own folders.

### Agents and rules

Named agents and the rules every agent follows are markdown files in the app's
config directory (`WIKI_AGENTS_CONFIG_DIR`, default `~/.config/wiki-agents`), not in a
vault, so every vault gets them. The first start writes `rules/wiki-llm.md` and four
agents (`agents/researcher.md`, `librarian`, `builder`, `reviewer`); after that the
files are yours: edits and deletions stick. The app reloads them when they change.
To have the same agents on every machine, point `WIKI_AGENTS_CONFIG_DIR` at a
Syncthing folder outside your vaults (outside, so an agent always has to ask before touching
its own instructions), and let it finish syncing before the first start on a new machine, or
that machine's fresh defaults would win over your edits. A Syncthing conflict copy
(`*.sync-conflict-*.md`) isn't loaded; the Agents screen lists it.

- An agent file's body is its instructions; its frontmatter holds `name`,
  `description`, `provider` and `model` (defaults for new threads), `sources`,
  and `autonomy` per action (`read`, `create`, `edit`, `commands`, `web`,
  `tools` for other MCP servers' tools, and `subagents` for starting the provider's
  own subagents, and `threads` for managing child app threads). Levels are
  `allow`, `ask`, or `deny`. The aliases `always` and `never` work too.
  Unknown keys are errors, so typos can't pass.
- `subagents` covers OpenCode's `subagent` tool and Claude Code's `Agent`; what a
  subagent then does follows the rest of the autonomy. A scheduled run denies every
  ask, so it can start subagents only when `subagents` is `allow`; its inbox result is
  the reply of the turn that started them, and their reports go on in the thread.
  Codex starts its subagents without asking and can't be stopped from starting them
  (checked with 0.169.0), so for Codex they are always allowed, and the agent screen
  says so.
  `concurrency`, from before the task queue was dropped, is still accepted and ignored.
- A file that doesn't load is listed on the Agents screen with the reason; the other
  agents still work. A thread whose agent is missing or broken fails its next turn
  saying so, rather than running without it.
- Each turn the thread's provider gets every `rules/*.md`, then the agent's
  instructions, then the vault's own `AGENTS.md` if it has one, and the agent's
  autonomy. OpenCode gets them as one session instruction entry (`<context
  key="wiki-agents">`) and session permission rules, sent only when they change; it
  reads `AGENTS.md` itself, so the app doesn't send it twice. OpenCode can't tell
  creating a file from editing one: both get the stricter level, and the agent screen
  says so. Claude Code gets them appended to its system prompt (rebuilt every request,
  so a change applies from the next turn on the same session) and the autonomy through
  the app's hook; it reads `AGENTS.md` and `CLAUDE.md` itself, so those aren't sent.
  Codex gets them as developer instructions and the autonomy through its sandbox and
  approval requests (see Codex, above).
- Pick a thread's agent in its header; it applies from the next message.
  The Agents tab (phone) or the right pane's Agents switch (desktop) lists agents
  with what they are doing in this vault, and shows each one's autonomy as written
  and as each provider enforces it.
- **Editing in the app**: **New agent** and **Edit** (on an agent's detail) open
  `/agents/edit`; the rules files are listed under the agents, with **New rules file**
  (`/agents/rules`). The agent form has name, description, provider and model (from
  the provider's list, `GET /api/providers/:id/models`), autonomy per action, knowledge
  sources and the instructions; **What each provider enforces** shows
  the saved version as each provider applies it. Saves are explicit (**Save**), and
  leaving with unsaved changes asks first.
  - **Only what the loader accepts**: the server builds the file and parses it exactly
    as the loader does, so the app never writes a file it would refuse. A refusal is
    a 422 with one `field: problem` per line, shown under its field.
  - **Edited in place**: an existing file's frontmatter is changed where it is, so
    comments, key order and keys the form doesn't show (`tags`) stay; settings at
    their defaults (no provider, model, description or sources) are removed.
  - **Hash-checked and atomic**, like note saves: `GET` returns the SHA-256 of the
    file, a save or delete sends it back (`baseHash`, or `hash` for a delete; `null`
    creates a file that mustn't exist), and anything else gets a 409 and writes
    nothing. The file is written to a hidden temporary file beside it and renamed over
    it (or hard-linked into place when new, so a file created meanwhile is never
    replaced). A 409 shows what is on disk against yours: field by field for an
    agent, a line diff for rules, with **Save mine over it** or **Use the disk
    version**.
  - **Deleting** moves the file to `.trash/agents/` or `.trash/rules/` in the config
    directory (`researcher 1.md` when the name is taken). Threads with a deleted
    agent keep their history and fail their next turn until they get another agent.
  - The catalog reloads before a save answers, so threads use the change from their
    next message.
- **Knowledge sources** (`sources`) limit what the agent may look things up in:
  `vault` (whichever vault the thread works in), `web`, and registered vaults by name,
  whole or some folders (`- vault: obsidian-vault` with `folders: [1-Active,
  3-Resources]`). No sources means no limits. Otherwise the vault tools reach only
  the listed vaults and folders: search and recent changes are filtered in SQL,
  backlinks, related notes and link resolution leave other notes out, and a note
  outside is refused with the agent's folders named; a vault not listed refuses every
  vault tool, while `vault_status` still answers. Without `web` among them, the web is
  denied whatever the autonomy says (the agent screen notes it). Vaults are named, not
  by id, because the config is synced between machines; a source naming a vault that
  isn't registered here is kept and shown as such. Sources limit the vault tools only:
  a provider's own file tools follow autonomy and the project's folders.
- `GET /api/agents`, `GET /api/agents/:id`, `PUT /api/agents/:id`
  (`{"agent": {...}, "baseHash"}`), `DELETE /api/agents/:id?hash=`, `GET`/`PUT`/`DELETE`
  `/api/rules/:id` (`{"content", "baseHash"}`), `PUT /api/threads/:id/agent`
  (`{"agentId": "researcher"}` or `null`), and `agentId` on `POST
  /api/vaults/:id/threads`.

#### OpenCode tests and recordings

The OpenCode adapter is tested against real OpenCode event streams recorded into
`apps/server/tests/fixtures/opencode/*.json` and played back by a fake server
(`fake-api.ts`), so tests spend nothing and need no OpenCode. To record them again
(after upgrading OpenCode, say), on OpenCode's default model unless `--model` says
otherwise:

```bash
nix develop -c npm run record:opencode -w @wiki-agents/server -- [scenario...]
```

One opt-in test runs a real turn on the installed OpenCode:
`WIKI_AGENTS_LIVE_OPENCODE=1 nix develop -c npx vitest run tests/live` (in
`apps/server`).
For a model-free MCP registration smoke test, run
`WIKI_AGENTS_LIVE_OPENCODE=1 nix develop -c npm test -w @wiki-agents/server -- tests/live/mcp-registration.live.test.ts`.
It starts real OpenCode, connects to the authenticated app endpoint, and removes
the registration without invoking a model.

#### Claude Code tests and recordings

The Claude Code adapter is tested the same way: real conversations recorded through
the real adapter and SDK into `apps/server/tests/fixtures/claude-code/*.json` (Claude
Code's messages, cut down, and what the app's hook and `canUseTool` answered), played
back by a fake SDK (`fake-sdk.ts`) that checks the adapter answers as it did when
recorded. Scenarios: as for OpenCode, plus create vs edit and a command the autonomy
denies. To record them again, on Haiku unless `--model` says otherwise (this spends a
little of your plan or credit):

```bash
nix develop -c npm run record:claude-code -w @wiki-agents/server -- [scenario...]
```

One opt-in test runs a real turn on the installed Claude Code:
`WIKI_AGENTS_LIVE_CLAUDE=1 nix develop -c npx vitest run tests/live/claude-code.live.test.ts`
(in `apps/server`).

The SDK lists a `claude` binary for every platform (about 330 MB each) as optional
dependencies. The root `overrides` point them at an empty stand-in
(`nix/claude-agent-sdk-no-binary`), so neither npm nor Nix downloads them; the app runs
your installed `claude`. When upgrading the SDK, keep it on the version whose
`claudeCodeVersion` matches the installed Claude Code.

#### Codex tests and recordings

The Codex adapter is tested the same way: real conversations recorded through the
real adapter and `codex app-server` into `apps/server/tests/fixtures/codex/*.json`
(Codex's notifications and requests during each turn, and what the adapter
answered), played back by a scripted app-server (`fake-app-server.ts`) that answers
the handshake, threads and models itself and checks the adapter answers each request
as it did when recorded. Scenarios: as for Claude Code, plus a command approved
outside the sandbox. Output of commands that read outside the vault (your skills,
say) is left out of the fixtures. To record them again, on gpt-5.6-luna unless
`--model` says otherwise (this spends a little of your plan or credit):

```bash
nix develop -c npm run record:codex -w @wiki-agents/server -- [scenario...]
```

One opt-in test runs a real turn on the installed Codex:
`WIKI_AGENTS_LIVE_CODEX=1 nix develop -c npx vitest run tests/live/codex.live.test.ts`
(in `apps/server`). After upgrading Codex, compare `providers/codex/protocol.ts` with
`codex app-server generate-ts --out <dir>`.

#### OpenCode client

The OpenCode client and protocol packages are pinned to 2.2.1. The app requests
only the events it handles so newer event types do not interrupt turns. The root
`overrides` uses the app’s version of `effect` for these packages.

### MCP servers

**Settings › MCP servers** lists the MCP servers the app will connect to on behalf of
every provider (GitHub, a browser), so a server is set up once instead of once per
provider. Each is a YAML file in the config directory, `mcp/<id>.yaml`, written by
the form or by hand:

```yaml
title: GitHub
transport:
  type: http                      # or stdio, with command, args, env and cwd
  url: https://api.githubcopilot.com/mcp/
  headers:
    Authorization: Bearer ${secret:github}
scope: app                        # app, project or thread: how many connections
default: false                    # true: every thread gets its tools
access: ask                       # optional: allow, ask or deny for all its tools, instead of the agent's autonomy
excludeTools: [delete_repository] # optional: the server's tools no agent gets and the app never calls
```

- Unknown settings are errors; a file that doesn't load is listed with the reason.
- Header and environment values may hold references that only the app resolves:
  `${secret:name}`, `${env:NAME}` or `${file:/path}`. Don't write a token in the file.
- Saving checks the file is still the version you opened (409 otherwise) and writes
  it atomically; **Delete** moves it to the config directory's `.trash/mcp/`.
- **Test** connects once, apart from the connections threads use, with the references
  filled in, and lists the server's tools (`<id>__<tool>`, read-only ones marked).
  A server that can't be reached shows why, never with a secret in it.
- **Agent tools:** enable **Give to every thread**, select servers in the
  project's **MCP servers** settings for all its threads, or list server IDs in
  an agent's **MCP servers** field (`mcp: [coffee-journal, github]` in its
  frontmatter). Each thread gets the combined tools through its existing
  `/mcp` entry, named
  `<server-id>__<tool>`. Missing servers and tools held back (names providers refuse,
  or longer than 60 characters with the prefix) are explained in conversation notices.
- **Autonomy and approvals:** the app decides each call, not the provider (providers
  let `<server>__<tool>` names on the thread's own entry through). A tool the server
  marks read-only (`readOnlyHint`) follows the agent's `read`; any other follows its
  `tools` (default `ask`). A server's `access` replaces the agent's level for all its
  tools, for every agent, so `access: allow` runs tools an agent's `tools: deny` would
  refuse. The level is read from the agent file at each call. `ask` opens an approval
  in the thread with the server, tool and arguments; an unattended (scheduled) run
  denies it with a notice. Calls run only during a turn; Stop refuses one waiting for
  approval and cancels one in progress. Text results over 100,000 characters per
  block are cut, saying so.
- Tools refresh at the next turn. A changed list renews the token and registers the
  provider entry again; OpenCode also gets a new entry name and removes the old one.
  A failed registration is retried on the next turn. Gateway calls time out after
  two minutes; an unavailable server leaves the vault tools working.

#### The browser (Playwright)

Frontend agents can open a preview, click through it, read its console and see
screenshots, through Microsoft's [Playwright MCP](https://github.com/microsoft/playwright-mcp)
server. The app adds it as the built-in server `playwright` when
`WIKI_AGENTS_BROWSER_MCP` names the program (a path, or a name on `PATH`). There is no
host path in the config folder, so a synced folder works on every machine. Give it to
an agent by listing `playwright` in its **MCP servers**.

- **home-manager:** `services.wiki-agents.browser.enable = true;`. The package defaults
  to nixpkgs' `playwright-mcp`, which comes with the Chromium of its own Playwright
  version, so nothing is downloaded. Set `browser.package` to use another build.
- **Without Nix:** `npm i -g @playwright/mcp`, `npx playwright install chromium`, then
  `WIKI_AGENTS_BROWSER_MCP=playwright-mcp`.
- **The app sets how it runs**, however it was installed. The browser is headless,
  with an in-memory profile and one browser per thread (`scope: thread`, closed after
  ten idle minutes). It runs in `<data dir>/browser`: Playwright lets it read and
  upload files only under that folder, so neither the project nor your home folder.
  Screenshots it saves go to `browser/output`.
- **The app's own addresses are blocked** in the browser (loopback, the configured
  host, and every address of the machine when listening on all of them). The app has
  no login and trusts requests to `localhost` or an IP, so an agent's browser must not
  reach it. This is Playwright's origin blocking, a guardrail: it doesn't stop a
  redirect, nor a `*.ts.net` name served by Tailscale.
- **Left out:** `browser_run_code_unsafe` (Playwright code in the server's own process,
  outside every sandbox), `browser_file_upload` and `browser_evaluate`.
- **Approvals:** `access` is unset. Screenshots, snapshots, console and network
  listings are read-only and follow the agent's `read`; navigation, clicks and typing
  follow its `tools` (default `ask`).
- **To change any of it,** write `mcp/playwright.yaml` (or press **Save** on the
  built-in server in Settings, which writes it with this machine's command and
  paths). The file replaces the built-in server completely, even when it doesn't load.

#### Browser sign-ins

For local dev apps with a plain test account (no MFA), a project can list **browser
sign-ins** (project Overview › browser sign-ins): a name, the sites it may be used on
(`http://localhost:3000`, plus an identity provider's if the login goes there), and
credentials: the name the agent types (`APP_PASSWORD`) and the secret in
Settings › Secrets whose value the browser types. Every thread in the project gets
them, whatever its agent, from its next message.

- **How:** the app writes the values to a dotenv file (mode 0600, in the stored
  secrets' folder, `secrets/run`) and starts the browser with Playwright's
  `--secrets <file>`. Playwright reads it once as it starts, and the app deletes it
  straight after. When the agent types a credential's name with `browser_type` or
  `browser_fill_form`, the browser types the value. Changing the credentials restarts
  the thread's browser.
- **Guards:** Playwright calls `--secrets` a convenience, not a security feature, so the
  gateway refuses a credential's name typed on a page outside the sign-in's sites (the
  page as the browser last reported it), and always asks first, even when the agent's
  `tools` is `allow`. The card shows the names, never a value. The values are redacted
  from every result, as Playwright also does, and `browser_evaluate` stays left out, so
  the page can't be read back by script.
- **Agents are told** the names in the project's instructions, and never to ask for a
  password in the conversation. A page wanting a sign-in the project lacks:
  `browser_sign_in_needed` shows a card in the thread linking to the project, with a
  new sign-in for the site ready to fill in.
- A server file sets `browserSignIns: true` (stdio only) for a browser to get them; the
  built-in browser has it, and keeps it when saved as `mcp/playwright.yaml`.
- Use test accounts with the fewest permissions, never a production admin. A value
  holding a single quote, a backtick and a double quote can't be written to the file.

Live check with the real browser (no model): `WIKI_AGENTS_LIVE_BROWSER=1
WIKI_AGENTS_BROWSER_MCP=$(nix build --no-link --print-out-paths
nixpkgs#playwright-mcp)/bin/playwright-mcp nix develop -c npx -w @wiki-agents/server
vitest run tests/live/browser.live.test.ts`. The same settings run
`tests/live/browser-sign-ins.live.test.ts`, which signs in to a fake login page through
the app's gateway: refused on another site, typed after approval, values never shown.

#### Connections

The app keeps its connections to the servers in a pool (`features/mcp-servers/pool-live.ts`):

- One connection per server for `scope: app`, one per project for `project` (a stdio
  server runs in the project's main working directory unless its file gives `cwd`; a
  thread outside a project gets its own), one per thread for `thread`. A connection
  unused for ten minutes is closed, which stops a stdio server's process.
- References are filled in only when connecting: `${secret:…}` from the secrets,
  `${env:…}` from the app's own environment, `${file:…}` from the file (one trailing line
  break dropped). A stdio server starts with what providers get (the app's environment
  without `WIKI_AGENTS_*` and the withheld names) plus its own `env`.
- A server that signs in (OAuth) gets the sign-in's token on every request, renewed as
  it runs out. Without a sign-in, requests go without one and a 401 says to **Connect**.
- Every value filled in, and every token sent, is replaced with `[redacted]` in errors,
  statuses and tool results, should the server echo it.
- MCP versions are tried newest first (2025-11-25, 2025-06-18, 2025-03-26, 2026-07-28),
  and the one that worked is tried first next time.
- After a failed connect the app waits 1 s before trying again, doubling to a minute.
  **Restart** closes the server's connections, forgets the failures and connects a
  shared (`app`) server again at once. An edited file opens a new connection on next use.
- Each server's line says whether it is connected, how many tools it has and the last
  problem. Tool lists are fetched on connecting and on **Test**; a server's
  `tools/list_changed` notice isn't seen (Effect's client doesn't pass it on).

API: `GET /api/mcp-servers` (with each server's `statuses`), `GET`, `PUT` and `DELETE
/api/mcp-servers/:id`, `POST /api/mcp-servers/:id/test` and `POST
/api/mcp-servers/:id/restart` (both `{ status }`; like `/api/secrets`, only for requests
addressed to an IP, `localhost` or a `*.ts.net` name).

#### Signing in (OAuth)

A server reached by URL that asks you to sign in (the coffee journal behind Keycloak,
Jira) gets **Connect** instead of a token. Leave out the `Authorization` header; give a
client id when the identity server has one registered for the app:

```yaml
title: Coffee journal
transport:
  type: http
  url: https://app.coffeesjournal.com/mcp
oauth:                            # optional
  clientId: coffee-journal-ai-agent   # leave out to register a client when connecting
  scopes: [coffee-journal:read]       # leave out for the scopes the server asks for
```

- **Connect** asks the server (its 401 and protected-resource metadata) which identity
  server to use, reads that server's metadata (Keycloak's
  `/realms/<realm>/.well-known/openid-configuration` included), and shows **Open the
  sign-in page** and **Copy link**. The page uses PKCE (S256), a one-time `state`, the
  server's URL as `resource`, and adds `offline_access` when offered, for a refresh token.
- The identity server sends you back to `<the address you browse the app at>/api/mcp-servers/oauth/callback`
  (e.g. `http://127.0.0.1:4320/…`, or the `ts.net` address). **That exact address must
  be a valid redirect URI of the client** at the identity server. Settings then says
  **Signed in**, also in the tab you pressed Connect in.
- When the callback can't reach the app (signed in on another device), paste the
  address you ended up at into the box and press **Finish signing in**. A sign-in
  must finish within ten minutes and doesn't survive a restart.
- Without a client id, the app registers itself (dynamic client registration) and keeps
  that client for the next sign-in from the same address. An identity server that
  allows neither is reported, asking for a client id.
- Tokens are kept with the stored secrets, encrypted in `secrets.enc` (not listed under
  Secrets), and renewed with the refresh token a minute before they run out. No API
  response contains one. **Sign out** forgets them.
- Identity server addresses must be HTTPS (plain HTTP only to this machine).
- The connection pool adds the token to its requests to the server (**Test** uses it).

API: `GET /api/mcp-servers/oauth/connections`, `POST /api/mcp-servers/:id/connect`,
`GET /api/mcp-servers/oauth/callback`, `POST /api/mcp-servers/oauth/finish`
(`{ url }`), `DELETE /api/mcp-servers/:id/connection`. Like `/api/secrets`, only for
requests addressed to an IP, `localhost` or a `*.ts.net` name.

### Secrets

**Settings › Secrets** holds the tokens MCP servers use as `${secret:name}`, and the
accounts projects' browser sign-ins type. Values go in and never come out: the page and
the API show names, dates and which servers and sign-ins use each, never a value.
**Replace** starts from an empty field.

- **Declared files** (preferred on NixOS): `WIKI_AGENTS_SECRET_FILES` (home-manager
  `secretFiles = { github = "/run/secrets/github"; }`) names a file per secret, from
  sops-nix, agenix or systemd credentials. The app reads it when it connects (a final
  new line is dropped) and stores nothing; Settings lists it and says if it can't be
  read. A declared name hides a stored one and can't be set or deleted in the app.
- **Stored secrets** (hosts without a secrets setup): entered in Settings, kept in
  `<data dir>/secrets/secrets.enc` (0600, folder 0700). Envelope encryption: a random
  data key encrypts each value with AES-256-GCM, bound to the secret's name; a key from
  the key source wraps the data key. Names and dates are in the clear.
- **Key source** (`WIKI_AGENTS_SECRETS_KEY`, home-manager `secretsKey`): `systemd-creds`
  (the key encrypted by `systemd-creds --user` for this user on this machine, TPM where
  there is one; systemd 256 or later), `file` (a 0600 key file), or `auto` (default:
  the first that works). The key lives at `WIKI_AGENTS_SECRETS_KEY_FILE` (default
  `$XDG_STATE_HOME/wiki-agents/secrets.key`, the systemd one beside it as `.cred`),
  outside the data directory, so a copy or backup of the data alone opens nothing.
  Secrets are per machine: enter them once on each.
- A lost or foreign key makes the store **unreadable**: Settings says so, and you
  delete the stored secrets and enter them again. There is no recovery or export.
- **Delete** refuses while servers or projects' browser sign-ins refer to the secret
  unless confirmed (`?force=true`); those then have no secret, and the response lists
  them (`stillUsedBy`, `stillUsedBySignIns`).
- `/api/secrets` answers only requests addressed to an IP, `localhost` or a `*.ts.net`
  name (403 otherwise), against DNS rebinding.
- `WIKI_AGENTS_SECRET*` variables are never passed to providers, even when
  `WIKI_AGENTS_PROVIDER_ENV_PASS` names them.
- **Resolved by the connection pool:** secrets go only to upstream connections,
  into headers or a stdio server's environment, never into an agent's.
- **Withheld from providers:** a variable an MCP server reads with `${env:NAME}` is
  kept from OpenCode, Claude Code and Codex (and from other stdio MCP servers), even
  when `WIKI_AGENTS_PROVIDER_ENV_PASS` names it. The list is read every turn and when
  a provider starts; a provider process already running when a server first refers
  to a variable keeps it until it restarts.
- **Out of every agent's reach:** the stored secrets' folder, the key and its `.cred`,
  every declared file and every `${file:…}` path are denied whatever the agent's
  autonomy:
  - Codex runs such threads under a permission profile (read everything, write
    nothing, those paths `none`), so its sandbox refuses them to every command,
    however it names them. Commands it asks to run outside the sandbox are denied when
    they name one.
  - Claude Code's tool hook denies file tools on them (searching a folder that holds
    one too) and commands that name one, also as `~/…` or `$HOME/…`.
  - OpenCode's session rules deny file actions and `external_directory` on them and
    commands that name one, and the app refuses any request reaching one.

  Outside Codex this is a best effort for commands: one that reaches a file without
  naming it (`cd` first, a glob, a variable) isn't caught. Real isolation needs a
  sandbox that denies the read, or a separate OS user.
- **Extra protected paths and `.env` files:** `WIKI_AGENTS_PROTECTED_PATHS`
  (home-manager `protectedPaths`) adds to that list, entries separated by commas: a
  path (`/…` or `~/…`, a file or a folder), a name pattern matched in any folder
  (`*.pem`; `*` and `?` as wildcards, no `/`), or `!` and a name for an exception. The
  default is `.env, .env.*, !.env.example`: every `.env` and `.env.local`,
  `.env.production`… but not `.env.example`. Set it empty to protect nothing extra.
  They're denied the same way, with these differences:
  - Codex: each name pattern is a deny glob below the working folder and a project's
    other directories (`<root>/**/.env`); an exception is cut out of the pattern, as
    Codex globs can only deny (`.env.`, `.env.[!e]*`, … `.env.example?*`). Codex lists
    a glob's matches as each command starts, so a `.env` made mid-session is denied
    from the next command on, but not to a process already running (a dev server). A
    `.env` outside those folders is denied only to the app's own checks (patches,
    commands outside the sandbox).
  - Claude Code: the hook denies file tools on a matching file or anything in a
    matching folder, and commands naming one, also through a shell glob (`cat .env*`,
    `.*`). Only unquoted words count as globs, as only those the shell expands: a
    quoted `.*` is a `sed` or `grep` pattern (`sed 's/.*/x/' file`), and a quoted glob
    a program matches itself (`find -name '.e*'`) isn't caught. A search of a folder
    that might hold one follows `read`.
  - OpenCode: its rules can't say "`.env.*` but not `.env.example`", so anything that
    might name one (`*.env*`) asks, and the app answers: refused when it reaches a
    protected name, otherwise as the agent's rules would have (`.env.example` read
    without asking when reading is allowed).

  This stops accidental reads (`cat .env`, reading it to "check the config"), not an
  agent set on the values: `source .env` is caught, but a dev server or test runner
  that loads `.env` itself isn't. For that, keep the real `.env` where the agent's user
  can't read it.

API: `GET /api/secrets`, `PUT /api/secrets/:name` (`{ value, expiresAt }`) and
`DELETE /api/secrets/:name`.

### Change review

Every note a turn changes in its thread's vault is recorded, with the version before
and after, and listed on the turn's card in the conversation: created, edited or
deleted, a diff, and **Undo**.

- **How it is recorded.** The indexer tells the change tracker
  (`features/changes/change-tracker.ts`) about every note whose content changes,
  before it forgets the old version; while a turn runs in that vault, the change is
  added to the turn's `file_changes` row for the path (the first version before,
  the last after; a note changed and changed back has no row). When the turn ends the
  vault is scanned once more, so writes the watcher hasn't reported yet count. The
  versions live in the index's `blobs`, which keeps every version a change refers
  to. Only notes (`.md`) are tracked; images and other files aren't.
- **Who made it.** A change is the agent's when the provider reported writing that
  file during the turn (OpenCode's edit, write and patch tools; replay's edit);
  otherwise it is **uncertain**: you, Syncthing, or one of the agent's shell commands.
  With two turns running in one vault, each records the other's unreported changes as
  uncertain.
- **Undo** (`POST /api/changes/:changeId/undo`) writes the version from before the
  turn back, or deletes a note the turn created, only if the file is still what the
  turn left. If it has changed since, undo is refused (409) and the card shows the
  three versions: before the turn, as the turn left it, and now
  (`GET /api/changes/:changeId`). Undoing is recorded in the thread
  (`change.undone`), and isn't itself recorded as a change of a running turn.
- **Proposed edits.** An edit approval shows each file's diff and is answered with
  **Apply** or **Deny**.
- **Edit warnings** on proposed edits and changed notes, never blocking: the body
  shrank below 70% of its old length, the frontmatter title or first heading changed,
  or frontmatter keys or tags were dropped.
- Diffs kept in the conversation are cut to 300 lines and 16,000 characters (the
  card says so); **Compare versions** shows the whole files.
- A note an agent changed says **edited by Researcher · 2 hours ago** next to its modified
  time, linking to the thread, until that change is undone.

Agents change files when their autonomy allows it or you approve. Dot-folders
(`.git`, `.obsidian`, `.trash`, `.stfolder`...) and Syncthing conflict copies are
hidden, and the path guard refuses anything that resolves outside the vault,
symlinks included.

### Schedules and the inbox

**Inbox** (header link, with the unread count) is one list across vaults, projects
and agents, live over the event stream's `inbox` topic: reminders, scheduled prompts' answers
(markdown, linking to the run's thread), approvals and questions waiting for you
(done once answered), and each thread's latest turn result (done when you send the
thread another message). Items can be snoozed (they come back unread), dismissed or
marked done; looking at the inbox marks them read.

**Schedules** (`/inbox/schedules`, or an agent's `schedule_*` tools) are of two kinds:

- a **reminder**: a message at a time, optionally linking a note or a thread; no
  model runs.
- a **scheduled prompt**: a prompt given to an agent at a time, in the schedule's own
  thread, one turn per run. It runs **unattended**: an approval is denied and a
  question answered "nobody is available" instead of waiting, each with a notice, and
  the inbox item lists what it couldn't do. The agent's final answer is the inbox
  item.

Times are local times in an IANA timezone (`WIKI_AGENTS_TIMEZONE`, default
`Pacific/Auckland`): once, every day, or on chosen weekdays. A time skipped when
daylight saving starts fires that much later (02:30 becomes 03:30); a time repeated
when it ends fires once, the first time. Every schedule shows its next date, time and
timezone.

The scheduler is an Effect fiber on the server's clock (`features/schedules/`).
Each occurrence is a `schedule_runs` row, unique per schedule and time, written in
the same transaction as its inbox item and the schedule's next time, so an
occurrence never fires twice, even across restarts. Times missed while the server
was off fold into one: a reminder arrives once, marked late; a scheduled prompt
follows its missed policy (`same-day` by default: run at startup if it is still the
same local day, otherwise record it as missed in the inbox; or `always`, `skip`).
One run per schedule at a time: a time that comes while a run is going is recorded
as skipped. A failed run is an inbox item and is never rerun automatically (**Run
now** starts a new one); three failures in a row pause the schedule and say so. Runs
show their status and cost.

Inbox items are delivered through a delivery outbox (`inbox_deliveries`), queued in
the same transaction as the item and sent by a worker per channel (`in-app`, the
live stream, and `web-push`, below), retried up to five times with backoff; failures
show on the item, and so does where it went or why it was skipped. A result is
stored before it is delivered, so a retry never reruns the turn.

### Notifications (Web Push)

**Notifications** (`/inbox/notifications`) sends inbox items to your devices with the
app closed. **Enable notifications** asks the browser's permission, subscribes it
through the service worker (`src/service-worker/index.ts`) and adds it as a device;
**Send test** sends one now and says what the push service made of it; **Remove** and
**Turn off here** stop them. Tapping a notification opens `/inbox?item=<id>`, with
the item outlined.

- Browsers allow it only on a secure origin: `http://127.0.0.1`/`localhost` on this
  computer, otherwise HTTPS. A phone needs the app's HTTPS address: serve it on your
  tailnet with `tailscale serve` (Run as a service, below). iPhone and iPad allow it
  only from the app added to the Home Screen (the app has a manifest and icons for that).
- Each device is one push subscription (`push_devices`). The push service answering
  404 or 410 removes the device; five other failures in a row disable it until it
  subscribes again. Each item's delivery to each device is recorded
  (`push_deliveries`), so a retry only goes to the devices that didn't get it.
- **What notifies you:** per group (reminders, agents waiting for you, scheduled
  prompts, turns), *notify at once*, *in the morning digest*, or *inbox only*
  (turns default to inbox only). The digest (default 08:00, in
  `WIKI_AGENTS_TIMEZONE`) is an inbox item listing what was held since the last one
  and still open. **Mute** stops all notifications; the inbox keeps everything.
  **Private previews** say only what kind of item arrived, never its text.
- **VAPID keys:** made on first start and kept in the database, or read from
  `WIKI_AGENTS_VAPID_KEYS_FILE` (`{"publicKey": "...", "privateKey": "..."}`,
  base64url, e.g. `npx web-push generate-vapid-keys --json`) to keep them in service
  secrets. Changing keys invalidates every subscription: devices must enable again.
- Sending: `web-push` signs and encrypts (aes128gcm) and the server sends with
  `fetch`, with a 24 h TTL; reminders and requests are `Urgency: high`. A push
  service accepting a notification doesn't prove the device showed it.
- The browser picks the push service: Chrome, Edge and Brave use Google's (FCM;
  in Brave turn on "Use Google services for push messaging"), Firefox Mozilla's,
  Safari Apple's. Payloads are end-to-end encrypted; the service sees only metadata.
  Chromium builds without Google services can't subscribe ("push service error").

The schedule tools (`schedule_create`, `schedule_list`, `schedule_update`,
`schedule_pause`, `schedule_resume`, `schedule_delete`, `schedule_run_now`) call
the same use cases as the API, follow the agent's `read` autonomy like the vault
tools, and show a receipt in the conversation (kind, next time and timezone, agent,
prompt, destination, and an edit link). They tell the agent to ask about genuinely
ambiguous times first. A scheduled prompt made in a thread defaults to that thread's
vault, project and agent.

End-to-end tests move the schedules' clock with `POST /api/test/clock`
(`{ "advanceMs": … }`), served only with `WIKI_AGENTS_TEST_HOOKS=true` (which also adds
the replay provider).

### Untrusted content

Notes are rendered on the server and sanitised (`rehype-sanitize`). Every vault file
served by `/api/vaults/:id/files` carries a CSP `sandbox`, so it gets an opaque
origin even when opened directly in a tab:

- images, SVG, PDF, JSON, and downloads: no script at all
- JSON files (`?json=` in the app) are drawn as a collapsible tree by the web app,
  using text interpolation only (never `{@html}`); only `http(s)` strings become
  links. A file holding JSON encoded as a string is shown decoded
- HTML pages (`?page=` in the app, inside `<iframe sandbox="allow-scripts">`):
  scripts run, so chart and report pages work, but they cannot reach the app's DOM,
  storage, or API, cannot fetch or send data (`connect-src 'none'`, images only from
  the app or `data:`), and cannot submit forms, open popups, or navigate the app.
  Scripts may load only from unpkg, jsdelivr, and cdnjs. `localStorage` and
  `sessionStorage` are replaced by in-memory stand-ins, since a sandboxed page can't
  use real ones. Never add `allow-same-origin` to the frame.

## Layout

```
apps/server/        Node + Effect HTTP server (API, SSE, MCP, actors, SQLite); serves the web build
apps/web/           SvelteKit SPA (adapter-static), no server code
packages/contracts/ Effect Schemas shared by both: <feature>/<operation>/{request,response}.ts
packages/search/    Pure search ranking shared by both (quick-switch fuzzy matching); no dependencies
nix/                package.nix (buildNpmPackage); home-manager module
design/             Claude Design mockup
```

## Configuration

| Variable | Default |
|---|---|
| `WIKI_AGENTS_HOST` | `127.0.0.1` |
| `WIKI_AGENTS_PORT` | `4317` |
| `WIKI_AGENTS_DATA_DIR` | `$XDG_DATA_HOME/wiki-agents` (`.data/` in `nix run .#dev`) |
| `WIKI_AGENTS_STATIC_DIR` | unset; the packaged binary points it at the web build |
| `WIKI_AGENTS_MIGRATIONS_DIR` | `apps/server/drizzle` |
| `WIKI_AGENTS_OPENCODE` | `opencode` (looked up on `PATH`) |
| `WIKI_AGENTS_OPENCODE_TODO` | `false`; `true` turns on OpenCode's experimental `todowrite` tool (`experimental.todo`, added to any `OPENCODE_CONFIG_CONTENT`) for the app's OpenCode server, so OpenCode threads show plans. It adds tool calls to multi-step turns; restart the app after changing it |
| `WIKI_AGENTS_CLAUDE` | `claude` (looked up on `PATH`) |
| `WIKI_AGENTS_CODEX` | `codex` (looked up on `PATH`) |
| `WIKI_AGENTS_BROWSER_MCP` | unset; set a command or path to enable the built-in Playwright MCP server |
| `WIKI_AGENTS_PROVIDER_ENV_WITHHOLD` | unset; environment variables kept from OpenCode, Claude Code and Codex, and so from every command an agent runs: names separated by commas, a trailing `*` matching a prefix (`AWS_*, NPM_TOKEN`). The app's own `WIKI_AGENTS_*` variables are always kept from them; everything else (`PATH`, `HOME`, `SSH_AUTH_SOCK`, Nix, provider keys) goes through. Restart the app after changing it |
| `WIKI_AGENTS_PROVIDER_ENV_PASS` | unset; variables passed to the providers anyway, over the list above and the `WIKI_AGENTS_*` rule (same form) |
| `WIKI_AGENTS_CONFIG_DIR` | `$XDG_CONFIG_HOME/wiki-agents` (rules and agents) |
| `WIKI_AGENTS_SECRET_FILES` | unset; secrets kept as files outside the app, `name=/path` entries separated by commas (`github=/run/secrets/github`), each usable as `${secret:name}` |
| `WIKI_AGENTS_PROTECTED_PATHS` | `.env, .env.*, !.env.example`; more that no agent may read or change: paths (`/…`, `~/…`), name patterns matched in any folder, `!` exceptions, separated by commas. Empty protects nothing extra |
| `WIKI_AGENTS_SECRETS_KEY` | `auto`; what protects the stored secrets' key: `systemd-creds`, `file`, or `auto` for the first that works. Applies when the first secret is stored |
| `WIKI_AGENTS_SECRETS_KEY_FILE` | `$XDG_STATE_HOME/wiki-agents/secrets.key` (the systemd-encrypted key beside it as `secrets.key.cred`); keep it out of the data directory |
| `WIKI_AGENTS_TIMEZONE` | `Pacific/Auckland`: the timezone new schedules use unless they say otherwise |
| `WIKI_AGENTS_TEST_HOOKS` | `false`; `true` serves `POST /api/test/clock` and adds the replay provider, for end-to-end tests only |
| `WIKI_AGENTS_VAPID_KEYS_FILE` | unset: Web Push keys are made on first start and kept in the database |
| `WIKI_AGENTS_VAPID_SUBJECT` | `https://github.com/alex-bartleynees/wiki-llm-agents`: the contact push services see (`mailto:` or `https:`) |
| `WIKI_AGENTS_WATCH_POLL_MS` | unset (file system events); set to poll vault files, e.g. `2000`, when the vault is a virtiofs or SSHFS mount whose changes the OS doesn't report |

## Run as a service

The flake exports a home-manager module, `homeManagerModules.default`, which runs
the app as a user service under `wiki-agents.target`. Add the repo as an input of
your NixOS or home-manager flake:

```nix
inputs.wiki-agents = {
  url = "github:alex-bartleynees/wiki-llm-agents";
  inputs.nixpkgs.follows = "nixpkgs";
};
```

Then, in the home-manager user (as a NixOS module or standalone, like `services.t3`):

```nix
imports = [ inputs.wiki-agents.homeManagerModules.default ];

services.wiki-agents = {
  enable = true;
  enableLinger = true;                                  # start at boot, keep running after logout
  vaults = [ "/home/alexbn/Documents/obsidian-vault" ];
  port = 4320;                                          # 4317 is `nix run .#dev`'s
  watchPollMs = 2000;                                   # vault on virtiofs (dev-vm) or SSHFS (exe.dev)
};
```

Options: `vaults`, `host` (default `127.0.0.1`), `port` (default `4317`), `dataDir`,
`configDir` (rules and agents; never written by Nix), `watchPollMs`, `opencode` (a
package; default: `opencode` from your user profile, which must be 2.2.x or 2.3.x), `opencodeTodo`
(default off; sets `WIKI_AGENTS_OPENCODE_TODO`), `claudeCode`
(a package; default: `claude` from your user profile, which must be 2.1.x), `codex`
(a package; default: `codex` from your user profile, 0.166 or later),
`environment`, `providerEnv.withhold` and `providerEnv.pass` (lists; set
`WIKI_AGENTS_PROVIDER_ENV_WITHHOLD` and `_PASS`), `secretFiles` (name → file; sets
`WIKI_AGENTS_SECRET_FILES`), `protectedPaths` (a list; default `.env`, `.env.*`,
`!.env.example`; sets `WIKI_AGENTS_PROTECTED_PATHS`), `secretsKey` (`auto`, `systemd-creds` or `file`),
`enableLinger` and `desktopEntry`
(default off). `nix flake check`
builds a home-manager configuration with the module (`checks.hm-module`).

- Agents run only while the machine is up and the service runs: threads pause with
  the machine, and later reminders and scheduled tasks will wait for it too.
  `enableLinger` keeps the service running without a login session.
- Logs: `journalctl --user -u wiki-agents -f`. Restart:
  `systemctl --user restart wiki-agents.target`. Migrations run at start, so an
  update is `nix flake update wiki-agents` and a switch.
- **Reaching it from another machine.** It listens on loopback by default. From the
  desktop, either tunnel (`ssh -L 4320:127.0.0.1:4320 dev-vm`, then open
  http://127.0.0.1:4320) or, on dev-vm's host-only network, set
  `host = "10.0.0.2"` and open port 4320 in the VM's firewall
  (`networking.firewall.allowedTCPPorts`). There is no login yet: whoever reaches
  the port can use the app, and the folder picker lists folder names this user can
  read, so don't listen on an address others can reach.
- **From a phone: `tailscale serve`.** Keep the app on loopback and let Tailscale
  give it HTTPS on your tailnet. Turn on MagicDNS and HTTPS Certificates in the
  Tailscale admin console once, then on the host:

  ```sh
  sudo tailscale serve --bg 4320      # https://<host>.<tailnet>.ts.net → 127.0.0.1:4320
  tailscale serve status              # what is served; `sudo tailscale serve reset` stops it
  ```

  Open `https://<host>.<tailnet>.ts.net` on any device on the tailnet. HTTPS makes it a
  secure origin, so notifications work there (on iPhone, add it to the Home Screen
  first). Only devices on your tailnet can reach it; the app still has no login, so
  don't share the tailnet or the machine without adding ACLs or a login.
- **The real vault.** Agent edits to the vault's notes are listed on each turn with a
  diff and undo (Change review, above); they follow each agent's autonomy, which asks
  before edits by default. Files other than notes, and anything outside the vault,
  have no in-app undo: use git, Syncthing versioning or backups.
