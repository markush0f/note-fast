# IraNotes

A digital notebook with rich-text pages organized into independent notebooks, offline editing, and cloud sync across web and Tauri desktop apps. The interface is currently in Spanish.

## Features

- Rich-text pages with formatting, task lists, code blocks, and links between pages.
- Multiple notebooks with pages, drag-and-drop page organization, favorites, and full-text search.
- Embedded charts and spreadsheets with formulas and multiple sheets.
- Inline images and downloadable PDF attachments (10 MiB per file, 100 MiB per account).
- Installable web app with offline editing and automatic sync; conflicting page edits keep both versions.
- Collapsible assistant chat with local Ollama and optional OpenAI, Anthropic, and Google Gemini models, with confirmed text proposals for the current page. Embedded spreadsheet editing is not yet supported. See [assistant setup](docs/ollama.md).
- Autosave, a 30-day trash, and light/dark themes.
- A customizable cover for each notebook with a title, description, icon, favorites, and its pages.
- Notebook backup and restore, plus per-page HTML and PDF export (via the browser print dialog).

## Quick start

With Docker Desktop running:

```sh
docker compose up --build -d
```

Open **http://127.0.0.1:1420** and create an account. Docker starts PostgreSQL, the API, and the frontend with hot reload; no `.env` file or local Bun installation is needed.

```sh
docker compose logs -f backend frontend
docker compose down
```

**Do not use `docker compose down -v` unless you want to delete stored accounts and data.**

### Installable / offline web app

Use the built frontend instead of hot reload (Docker Compose 2.24.4+):

```sh
docker compose -f compose.yaml -f compose.pwa.yaml up --build -d
```

Open the same URL online first and wait for **Sincronizado**. Install from your browser menu if desired. Reopening offline requires the application download to finish (see Settings); remote hosting requires HTTPS. See [offline and attachment details](docs/offline.md).

## Web demo

```sh
bun run build:demo
bun run preview:demo
```

Open the URL printed by Vite. The demo opens directly with fictional notebooks, sample pages and a simulated assistant. Edits and attachments stay in the current browser.

The build writes the static demo to `web-dist/`. Deploy the entire directory as a standalone static site, using `index.html` as its entry point. Keep the `assets/` directory and the other generated files alongside it.

The standalone Docker service builds `web-dist/` from the checked-out source and serves it with Nginx:

```sh
docker compose -f compose.demo.yaml up -d --build
```

The demo listens on `http://127.0.0.1:8081` by default. For automatic deploys on push, point your Git-connected hosting service at this repository and use the Dockerfile target `demo` on port 80. For a Compose deployment, select `compose.demo.yaml`. Set `DEMO_ALLOWED_ORIGINS` to a space-separated list of origins if you want to embed the demo elsewhere.

## Development

Install [Bun](https://bun.sh), then run:

```sh
bun install
bun run dev
```

The web app requires the backend for authentication and storage. See [server/README.md](server/README.md) for backend setup and tests.

```sh
bun run typecheck
bun run test
bun run test:frontend # frontend only
bun run build
```

### Frontend structure

The frontend is organized by feature rather than flat `components/` and `lib/` folders:

```text
src/
  app/                 # App composition, global styles, PWA service worker
  features/
    assistant/         # Chat UI and assistant API
    auth/              # Sign-in / sign-up UI
    editor/            # Editor, blocks, extensions, formatting, links, toolbar
    settings/          # Preferences and backup import UI
    workspace/         # Notes/notebooks model, explorer, icons, trash, export
  infrastructure/      # Cloud API, persistence, attachments, offline sync
  shared/              # Reusable UI primitives, theme, generic utilities
  main.tsx             # Browser entry point
```

Frontend tests live separately in `tests/frontend/`, mirroring the source folders
and importing the actual modules from `src/`. Keep new tests there, not alongside
production files. Backend tests remain in `server/tests/`.

Keep feature-specific components and logic within their feature. Use `shared/`
only for domain-independent code, and `infrastructure/` for external services and
persistence. `app/` composes these modules; import modules directly rather than
adding catch-all barrel files.

### Desktop

Zoom the whole interface with `Ctrl` + `+` / `-`, or `Ctrl` + `0` to reset. On macOS, use `⌘` instead.

The desktop app shares the same frontend, accounts, and cloud sync as the web app, storing notebooks and attachments locally in SQLite (`sqlite:ntbk.db`). Desktop builds connect to `http://127.0.0.1:3000` by default (the local Compose server). To ship builds that connect to a shared server, set the GitHub Actions repository variable `VITE_API_URL` to its HTTPS origin. A local build can set the same variable at build time. The sign-in screen exposes a custom origin under **Configuración del servidor**. Include the Tauri origins (`tauri://localhost`, `http://tauri.localhost`, `https://tauri.localhost`) in the backend's `APP_ORIGINS`. The web and desktop apps share the assistant. Connecting a ChatGPT plan requires a local backend. See [assistant setup](docs/ollama.md#usar-tu-plan-de-chatgpt).

Published downloads are linked from the web sign-in screen and Settings. They come from the latest GitHub Release:

- Linux: `.deb` and AppImage
- Windows: NSIS installer
- macOS: Apple Silicon and Intel `.dmg` files

To download without opening a browser, use the script for your system. No Python or GitHub account is required.

**Linux x64 and macOS (Intel or Apple Silicon)** — [shell script](scripts/download-ntbk.sh), requires `curl`:

```sh
sh scripts/download-ntbk.sh
```

Pass a destination directory as the last argument to save outside the current directory. On Debian-based Linux, add `--appimage` to download the AppImage instead of the `.deb`.

**Windows x64** — [PowerShell script](scripts/download-ntbk.ps1):

```powershell
.\scripts\download-ntbk.ps1
```

Use `-OutputDirectory` to choose another folder. Both scripts download without installing or running the file. No native package is published for Linux ARM, Windows ARM, mobile, or other systems; use the web app where available.

When an update is ready, IraNotes shows an **Actualizar app** banner. In the PWA, close any other IraNotes tabs or windows before applying it. If you have the PWA open from before this feature shipped, close and reopen it once to get the banner for future updates.

Official Windows, macOS and AppImage builds install verified updates in-app. The Debian package opens the download page instead. Install the first updater-enabled desktop release manually. Updater signatures are separate from OS code signing; macOS and Windows may still warn about the installers.

Before the first signed release, use `bun run tauri signer generate -w ~/.tauri/ntbk.key` (keep the private key backed up outside the repository). Set the GitHub Actions repository variable `TAURI_UPDATER_PUBLIC_KEY` to the contents of the `.pub` file. Set the secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` to the private key contents and password. Keep the same signing key for future updates.

Bump `version` in `src-tauri/tauri.conf.json`, then push a matching tag. The [desktop release workflow](.github/workflows/desktop-release.yml) publishes the installers and `latest.json`. A manual workflow run builds artifacts without publishing or enabling the updater.

For a local build, install Bun, Rust, and the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/), then run:

```sh
bun run desktop:dev
bun run desktop:build
```

Build on the target platform. Bundles are generated in `src-tauri/target/release/bundle/`.

#### Validate Windows x64

The **Windows installer** job in [CI](.github/workflows/ci.yml) builds and silently installs the NSIS package on a hosted Windows runner. Download the `ntbk-windows-x64` artifact for the candidate commit to test on clean Windows 10 22H2 and Windows 11 x64 machines.

1. Install as a standard user, verify WebView2 setup if the runtime is missing, and launch IraNotes from the Start menu.
2. Set a test server under **Configuración del servidor**, sign in, and sync a note with an attachment. Go offline, edit the note, exit, and reopen IraNotes. Check the saved edit and attachment, reconnect, and confirm the edit reaches the web app. Verify all three zoom shortcuts.
3. Use Windows PowerShell 5.1 to download the public installer to an empty folder with `-OutputDirectory`. Verify the filename and test the web app's Windows download link. Install v0.1.1, create a test notebook, and run the candidate installer over it. Verify the notebook is still accessible.
4. Build two successive versions with the same test updater key, an isolated HTTPS manifest endpoint, and `VITE_DESKTOP_UPDATER=true`. Install the older build, publish the newer signed updater artifact and manifest to that endpoint, then verify the in-app update installs, restarts IraNotes, and preserves the notebook.

Record the Windows version, tested commit, and result for each check. The hosted runner checks packaging and silent installation. The desktop checks above cover the interactive Windows experience.

## Stack and storage

React 19, TypeScript, Vite, Tailwind CSS 4, Tiptap, Recharts, and Univer Sheets. The backend uses Bun, Hono, Better Auth, and PostgreSQL; the desktop app uses Tauri 2 and SQLite.

Web notebook pages and attachments are stored per account in PostgreSQL, with an account-scoped IndexedDB copy for offline use. An existing local notebook is imported when an account first opens without one, keeping the local copy as a backup. Desktop notebooks remain separate and do not sync with web accounts.

Spreadsheets do not support XLSX/CSV import or export, collaboration, or chart-linked data. JSON backups include attachments and editable charts and sheets; HTML exports are static.
