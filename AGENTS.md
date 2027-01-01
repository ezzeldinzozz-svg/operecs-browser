# Working on Operecs: guide for any coding agent

Read this first, whichever agent you are (Antigravity, Codex, Cursor, Claude Code…). It says how to work here.
The details are in the other documents, so that each fact has one home:

| File | What it's for |
|---|---|
| `AGENTS.md` (this) | The rules, the commands, and the traps |
| [`HANDOFF.md`](HANDOFF.md) | Status, architecture, setup on a new computer, known issues. Search it for the feature you touch; it is long |
| [`WORKFLOW.md`](WORKFLOW.md) | The steps from a change to a release and the website |
| [`FEATURES.md`](FEATURES.md) | What to build next, in order. The owner edits it |

**Operecs** is a web browser built on Electron, for daily use on Apple silicon Macs, and released for Windows and Intel Macs too.
It is plain JavaScript: no framework, no TypeScript. The website and the sync server are in the same repository.

## The owner

- Always answer in English, even when they write in Arabic. Arabic text in the product stays Arabic.
- They want finished, polished work and direct answers. They shouldn't have to point out interface flaws: look at a picture of what you changed before you say it's done.
- They test on a Mac and on a Windows PC. A bug they report on Windows usually needs Windows to reproduce.
- Say what you tested and what you couldn't. Don't call something fixed because it should be.

## Rules

1. **Ask before you commit, push or release.** Do each only when the owner says so. Updating `live` after a published release needs no question.
2. **This repository is public.** Never commit tokens, anything from `~/.browser-release/`, or private details from the owner's screenshots, accounts or browsing.
3. **Never edit or delete the installed app's profile** (`~/Library/Application Support/Browser`). It holds the owner's real data. Tests use throwaway profiles.
4. **Commit and push as `ezzeldinzozz-svg`** with its noreply email. The commands are under "Setting up on a new device" in `HANDOFF.md`.
5. **In the same commit as the change:** what users notice goes under `"next"` in `pages/changelog.json` (then run `node scripts/website-changes.js`); features, architecture, setup or known issues go in `HANDOFF.md`, with its "Last updated" line.
6. **Focus:** Apple silicon Mac, English. Don't extend Windows, Linux, Intel Mac or translations unless the owner asks, as they do for Windows bugs.
7. **Electron is pinned** to an exact version of castlabs' build. Change it only on purpose.
8. **Decided, don't bring back:** no built-in AI, no built-in password manager, no "watch a page for changes".
9. **Bot checks:** never complete or get around one, and don't make Operecs pretend to be another browser to pass one. Correcting something false that Operecs says about itself is fine.
10. The phone remote's page is another repository, `operecs-remote`, shared with Operecs Player. Its `main` changes only through pull requests; read its `CLAUDE.md` first.

## Start

```bash
npm install --allow-git=all
npm start
```

`npm start` builds and runs Operecs with a development profile of its own. Needs Node 22 or later.

## Where things are

- `main.js`: windows, tabs, layout, sessions. Large; new features get their own file in `lib/`.
- `lib/`: one file per feature. They reach names in `main.js` as `M.<name>` through `lib/context.js`; a new name needs a getter in the `<lib-context>` block near the top of `main.js`.
- `lib/ipc.js`: every message from Operecs' own pages. Each handler names who may call it; `preload.js` offers it to the page.
- `ui/`: the toolbar, tabs and sidebar. `pages/`: Operecs' own pages (`browser://settings` and so on).
- `capture-preload.js`: runs in every website before its own scripts. Handle with care: a mistake here breaks sites.
- `page-tools/`, `preload.js`: bundled into `gen/` by `npm run build`. Never edit `gen/`.
- `website/`, `sync-server/`: one container at https://browser.operecs.com.

## Test

```bash
npm run build
node scripts/gate-test.js
node scripts/gate-test.js sidebar
```

- Each `scripts/*-test.js` covers one area and says what at its top. Many take the name of one part. Run what covers your change, then `window-test.js` and `feature-test.js`.
- Pictures: `SHOTS=/some/folder node scripts/gate-test.js sidebar` (the folder must exist).
- At most two suites at once; `shared-test.js` and `webapp-test.js` alone. `smoke-test.js` needs a packaged app.
- For a bug, write the check first and see it fail. Then fix it and see it pass.
- New suites use `scripts/test-harness.js` and a free block of ports. Tests don't show windows, make sound, or touch the real clipboard.
- **Windows:** GitHub runs the suites on Windows for every push to `main` (`.github/workflows/build.yml`). The first failure skips the rest. To try something on Windows only, push a temporary branch whose workflow runs just that, and delete it afterwards. That is a push too, so ask first.

## Release

Only when the owner asks, on a clean tree with notes under `"next"`:

```bash
npm run release -- X.Y.Z --all-platforms
```

- It tags, waits for GitHub's Windows run, signs on the Mac and publishes. Only a Mac with `~/.browser-release/` can do it.
- If it stops after the tag was pushed, find out why first. Then `npm run release -- --resume --all-platforms`. It refuses when app files changed since the tag.
- Check that all 8 files download. Then update the website, which redeploys by itself:

```bash
git push origin main:live
```

- It's away for up to two minutes. Then check https://browser.operecs.com and `/v1/health`.

## Traps

- In draggable areas (`-webkit-app-region`), the element later in the page wins, and clicks made by scripts don't notice. `buttons-test.js` uses real presses.
- Something centered in a box whose width is animated jumps. Position it from the edge that stays.
- Two things sharing one timer cancel each other. Give each its own.
- On Windows, ask the system rather than Electron's shortcuts (`lib/defaultbrowser.js`, `lib/nativehost.js`).
- Tests that depend on the time of day or on Operecs' own timers fail now and then. Fix the test; don't just run it again.

## Open now

- **Signing in to Cloudflare keeps refreshing** (the owner's Windows PC). Their human check fails with error 600010 and starts over every 3 seconds. Measured on 2026-12-30: on GitHub's Windows and Mac machines Operecs and plain Electron without any of our code fail, while Edge or Chrome on the same machine nearly always pass; on the owner's Mac Operecs passes. Our ad blocker, fingerprinting protection, cookie blocking and page scripts make no difference there. Not known: whether the owner's PC fails for the same reason (try a private window, and without a VPN). See rule 9.
- **iCloud Passwords on Windows** (`lib/nativehost.js`) works with a stand-in app; the owner still has to confirm it with Apple's.

Known limits and older open points: "Status" in `HANDOFF.md`.

## Before you say it's done

- [ ] The check failed before the fix and passes after it
- [ ] The suites around it pass
- [ ] You looked at a picture, if it can be seen
- [ ] `changelog.json` and `HANDOFF.md` are updated
- [ ] You told the owner what is not tested, and asked before committing
