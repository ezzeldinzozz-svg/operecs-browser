# Operecs browser workflow

How a change goes from idea to installed app. `HANDOFF.md` has the full detail; this is the order of the steps.

## 1. Start

1. Read `HANDOFF.md` (status, architecture, known issues) and pick the work from `FEATURES.md`.
2. On a new computer, follow "Setting up on a new device" in `HANDOFF.md`.
3. Pull the latest `main`, then run `npm start`. It uses its own test profile, separate from the installed app.

Current focus: Apple silicon Mac, English only. Windows, Linux, Intel Mac and translations are parked.

## 2. Make the change

- Keep Electron on its pinned version unless the change is an Electron update.
- Never edit or delete the installed app's profile while testing. It holds real bookmarks and history.

## 3. Test

- Run `npm run build` first, then the script in `scripts/` that covers the change, such as `feature-test.js`, `smoke-test.js`, `sync-test.js` or `remote-test.js`.
- "Testing notes" in `HANDOFF.md` covers debugging, packaged builds and the updater.

## 4. Update the documents in the same commit

- `pages/changelog.json`: add each change users can see under `"next"`.
- `FEATURES.md`: update the feature's place in the list.
- `HANDOFF.md`: update it when features, architecture, setup, known issues or the roadmap change, and refresh "Last updated".

## 5. Commit and push

- Commit and push as `ezzeldinzozz-svg`, using its GitHub noreply email.
- Never commit anything from `~/.browser-release/`, or any token. This repository is public.
- A push to `main` starts the build checks in GitHub Actions. It does not publish a release.

## 6. Release

1. Make sure the git tree is clean.
2. Run `npm run release`, or `npm run release -- <version>` for a specific version. Add `--critical` for a security fix.
3. If it stops after the tag is pushed, run `npm run release -- --resume`.
4. If the upload is interrupted, the release stays a draft. Finish it with the commands in `HANDOFF.md`.

Update manifests are signed on the Mac. The signing keys never go to GitHub.

## 7. Website and sync server

The website and the sync server share one container at https://browser.operecs.com. Coolify follows the `live` branch and redeploys by itself whenever that branch is pushed. A push to `main` deploys nothing.

1. Wait until the release is published and its downloads work: the website names the new version.
2. Run `git push origin main:live`. For a website or server change without a release, do the same, as long as the website doesn't name an unpublished version.
3. The site and sync are away for up to two minutes. Then check the live page and `/v1/health`.
