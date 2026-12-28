# Privacy

Operecs has no accounts, no telemetry, no analytics and no crash reporting. Your bookmarks,
history, settings and site permissions stay on your computer, in the
browser's profile folder (`~/Library/Application Support/Browser` on macOS; the folder keeps its original name).

## What goes over the network

Besides the websites you visit, Operecs itself contacts:

| What | Where | When | What's sent |
|---|---|---|---|
| Update check | `github.com/ezzeldinzozz-svg/operecs-browser` (GitHub Releases) | At launch and every 6 hours, or when you click Check for updates | A normal web request for the release info and, when there's an update, the update file |
| Ad and tracker block lists | Ghostery's CDN (`cdn.ghostery.com`) | First launch, then about once a week | A normal web request for the lists |
| Dangerous-site lists (phishing and malware) | malware-filter on GitLab Pages (`malware-filter.gitlab.io`) | First launch, then every 12 hours (unless turned off in Settings → Privacy) | A normal web request for the lists. Addresses you open are checked on this device and never sent |
| Your search engine | The one you choose (DuckDuckGo by default) | When you search from the address bar | What you typed |
| Search suggestions (off by default) | Your search engine's suggestion service | Only if you turn on "Show search suggestions": as you type in the address bar (not in private windows) | What you're typing, without cookies |
| Page translation (only when you choose Translate) | Google Translate (`translate.googleapis.com`) | When you translate a page; never in private windows | The page's text, without cookies |
| AI agents (only if you turn them on) | Nothing leaves your Mac from Operecs: Claude Code, Codex or other tools on this Mac connect to Operecs locally (127.0.0.1, with an access key) | While they work | Pages in the Agent window, and your open tabs only if you allow it. What those tools then send to their AI provider is up to them |
| Phone remote (only if you turn it on and add a phone) | `browser.operecs.com` (our server) | While the remote is on | Tab titles and sites, what is playing and its cover, your phone's commands, and any photos, files or text you send from it, **encrypted between the phone and the computer**; the server passes them on without storing them and can't read them. It sees a room id, message sizes and times, and both IP addresses. Private windows are never included. The phone's page itself is loaded from that server |
| Sync (only if you set it up) | The sync server you choose (ours runs on our VPS) | Every few minutes and after changes, while sync is on | Your synced data (settings, bookmarks, history, open tabs, addresses, site settings, extension list), **encrypted on your device** with a key from your sync code that never leaves your devices; the server can't read it. It sees an id for your sync chain, record sizes and times, and your IP address |
| Shared spaces (only if you share a space or join one) | `browser.operecs.com` (our server) | While you have a shared space | The space's tabs (addresses, titles, site icons), its groups and look, the name and color you chose, which tab you're on and, when somebody is on the same page, where you point, **encrypted on your device** with a key that is only in the link. The server can't read it; it sees an id for the space, sizes and times, and the IP addresses of those in it. Everyone who has the link can read the space |
| Satchel (only if you connect one) | The Satchel address you type | While it's connected, for the notes you link to a page | Those notes' text and your access key |
| Crash reports (only if you turn them on; off by default) | Sentry (`sentry.io`) | When Operecs itself crashes or hits an error | What went wrong (error, stack trace, Operecs version, operating system, and the computer's chip, memory and screen size). No web addresses, page content, browsing history, device name or home folder |
| Weather (only if you choose a town for the new tab) | Open-Meteo (`api.open-meteo.com`; the town search asks `geocoding-api.open-meteo.com`) | When a new tab opens, at most every 30 minutes; never in private windows | The area, rounded to about 10 km, and what you type when searching for the town. No cookies, no account |
| Live pieces (only the ones you cut out) | The site each piece is from | While you look at a new tab, or while the piece floats | What the site itself asks for, as in a tab |
| Skipping sponsors in videos (off by default) | SponsorBlock (`sponsor.ajay.app`) | When you play a YouTube video; never in private windows | The first four characters of a scrambled form (a hash) of the video's id. Thousands of videos share them, so the service can't tell which one you watch. No cookies |
| Point and fix (only for sites that run on your own computer) | Nothing leaves your computer from Operecs: it starts the Claude Code you have installed | When you send it what you pointed at | What you pointed at and wrote, and the folder of that site. What Claude Code then sends to Anthropic is between you and them |
| Apps in the side panel (only the ones you add) | The app's own site | While Operecs runs, for apps you keep awake; otherwise while you use them | What the site itself asks for, as in a tab |
| Check This Page (only when you open it) | Where the page's own share picture is | When you check a page | A request for that picture, without cookies |
| Site icons | The site you're visiting | When a page has an icon | A request for the icon, without cookies |

These requests include your IP address and a standard browser user agent, like any web request.

## Importing from another browser

Importing reads the other browser's files on this computer (bookmarks, history and, if you tick
Sign-ins, its cookies) and copies them into Operecs. Nothing is sent anywhere. On a Mac, reading a
Chromium browser's sign-ins asks macOS for that browser's "Safe Storage" key in your keychain, and
reading Safari needs Full Disk Access; both are your choice and only used for the import.

## Private windows

Private windows keep cookies, site data, history, permissions and the download list in memory
only, and erase them when the window closes. Files you download stay on disk.

## Third-party cookies and trackers

By default Operecs blocks third-party cookies and known ads and trackers. You can change both in
Settings. Sites can ask to use their cookies while embedded; you'll be asked first.
