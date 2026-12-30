# Local Tuber

Local Tuber is a free, local-first PNGTuber for streamers. Keep CPU and memory use low, keep the control panel off stream, and make the core experience work without OBS, an account or an internet connection.

## Starting or resuming work

- [PNGTuber-Plan.md](PNGTuber-Plan.md) contains the **roadmap and current development status**. Start with the relevant milestone under “Build order and acceptance gates”. Check its open verification items even if a later version has shipped. Read “Design guidance through 1.0” for architectural decisions.
- Check `git status --short`, recent commits and the relevant diff. Preserve other contributors’ work. Use `package.json` and [CHANGELOG.md](CHANGELOG.md) for version history. A local build or commit does not establish that a release was published.
- [README.md](README.md) describes user-facing behaviour. [CONTRIBUTING.md](CONTRIBUTING.md) covers prerequisites, development and testing. Consult [docs/automation.md](docs/automation.md) for the client contract and [docs/release.md](docs/release.md) for release checks.

## Where changes belong

| Area              | Start here                                               | Preserve                                                                                                                                                                         |
| ----------------- | -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Desktop           | `src/panel.tsx`, `src/Settings.tsx`, `src/Interface.tsx` | React, strict TypeScript and CSS Modules. Keep preview tests private and scrolling inside components.                                                                            |
| Avatar            | `src/Avatar.tsx`, `src/motion.ts`, `src/overlay.tsx`     | Preview and overlay share the renderer. Use browser APIs only in shared code. Avoid remounting media on level updates.                                                           |
| Audio             | `src-tauri/src/{audio,mic,obs,detector}.rs`              | Rust owns capture and detection. Consume levels locally. Keep speech response independent of WebView timers and minimisation.                                                    |
| State and actions | `src-tauri/src/library.rs` and `library/`                | Rust owns durable state. Route UI, hotkeys and integrations through the same validated operations. Temporary actions must leave saved selections intact.                         |
| Local services    | `src-tauri/src/server.rs`, `src-tauri/src/control.rs`    | Keep the read-only overlay separate from opt-in authenticated control. Preserve loopback, Host and Origin checks. Keep paths, secrets and desktop APIs out of the public stream. |

## Task-specific guidance

Read the relevant skill when working in its area. These files are ordinary Markdown for tools without skill discovery.

- [Desktop UI motion](.agents/skills/local-tuber-ui-motion/SKILL.md) for mounting, removal, tab navigation and reduced motion.
- [Profile changes](.agents/skills/local-tuber-profiles/SKILL.md) for persistence, preset relationships, upgrades and restore.
- [Windows packaging](.agents/skills/local-tuber-windows-build/SKILL.md) for versioned builds, isolated desktop checks and installer or portable verification.

## Verification and handoff

Use Node 24, npm and stable Rust. Run `npm ci` on a fresh checkout. Use `npm run tauri:dev` for desktop IPC. The standalone Vite server cannot exercise native commands.

- For app changes, run the relevant checks from [Checks](.github/workflows/checks.yml). From the root use `npm run lint`, `npm run format:check`, `npm test` and `npm run build`. Build both frontend entries before compiling Rust. Overlay edits need a native rebuild and restart because the server embeds `overlay-dist`.
- Inside `src-tauri`, use `cargo fmt --check`, `cargo clippy --locked --all-targets -- -D warnings` and `cargo test --locked`. For documentation-only work, check formatting, links and `git diff --check`.
- Use disposable profiles for mutating tests. Respect the current contributor’s permissions for live capture, installs and app restarts. Leave mixer routing, existing OBS scenes, Streamer.bot actions and rewards untouched. Keep private profiles, backups and credentials out of Git.
- Update the roadmap when scope, status or verification changes. Mark only verified work complete. Document user-visible changes in the README and release notes as appropriate. Keep version bumps tied to planned builds.
- In the handoff, identify what changed, checks run and any outstanding work. Distinguish mocks, live devices, local builds and CI results. Keep commits local unless asked to push. Publishing requires explicit approval.
