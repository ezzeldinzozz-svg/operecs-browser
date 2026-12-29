# Operecs features

**Focus until we go public: Apple silicon Mac, English only.** Windows, Linux, Intel Macs and
other languages are parked (see the end) — the code that exists for them stays, but we don't
build, test or extend it until we decide to go public.

Edit freely: move lines between sections, delete what you don't want, add your own.
`[ ]` to do · `[x]` done. The old detailed checklist (all platforms) is in
`research/features-archive.md`.

---

## To do — must have for 1.0

- [x] **Bug: parts of YouTube are invisible until a refresh** (fixed 2026-12-16: the ad blocker's YouTube scripts failed half-way and YouTube held videos back; they're now off on YouTube unless "Block ads in YouTube videos" is on) (owner, 2026-12-15). Happens often, only noticed on YouTube: the sidebar is missing or grayed out when opening YouTube, the video itself isn't there after clicking a video, a Short doesn't appear after clicking it. Refreshing always fixes it. Not investigated yet. First things to try: the same clicks with the shield off for youtube.com (ad-block hiding rules and scripts), then with "Reject cookie banners" and fingerprinting protection off
- [x] iCloud passwords through neo (Settings → Profiles and autofill): the owner tried it with the real neo and Apple's helper, and it works (2026-12-28). Every saved login is in the list; more than six scroll
- [x] Check by hand: password-manager extensions sign in and autofill (Bitwarden confirmed 2026-10-10)
- [x] Check by hand: device chooser for Serial / Bluetooth in the installed app (confirmed 2026-10-23)
- [x] Check by hand: dragging a file onto the window opens it (fixed and confirmed 2026-10-23)
- [x] Check by hand: media keys / Now Playing control the playing tab (confirmed 2026-10-10)
- [x] Storage: history in SQLite (History.sqlite; bookmarks stay in JSON — small and written rarely)
- [x] Full-text history search (FTS5; every word as a prefix)
- [x] Security routine: weekly GitHub Action opens a pull request for a newer Electron patch (with CI); `npm run release -- X.Y.Z --critical` makes installed copies restart for the update within 10 minutes
- [x] Mixed content: lock turns to a warning when a secure page actually loads something over http (Chromium upgrades/blocks most); insecure form submissions from https pages ask first (with HTTPS-Only on they're upgraded)
- [x] Ask before closing a window or quitting (Cmd+Q / menu) when a page has unsaved changes; one dialog names the tabs

## To do — should have

- [x] Show the download speed while a file is downloading (owner, 2026-12-15)
- [x] Download progress on the Dock icon (taskbar on Windows), with time left next to the speed (2026-12-16)
- [x] One sound at a time: when a tab starts playing sound, other playing tabs pause; can be turned off in Settings (2026-12-16)
- [x] Profiles: everything separate per profile (each runs as its own Operecs process with its own folder); profile button with the profile's color in the toolbar; add / rename / recolor / delete in Settings. Each open profile has its own Dock icon
- [x] Address & contact form autofill (not passwords): pick a saved address under a focused field; offered to save on submit; Settings → Addresses
- [x] Print preview with page range and layout — on Mac the system print panel provides it (preview, pages, orientation, scale, Save as PDF); a built-in preview is only needed for Windows/Linux (parked)
- [x] New tab: background image or color, show/hide shortcuts and bookmarks, site icons on tiles, pin / edit / remove / add shortcuts (Customize button)
- [x] Resume interrupted downloads where they stopped (also after quitting Operecs, when the server supports it)
- [x] Auto-delete history older than 7/30/90/365 days; clear history, downloads, cookies or cache when Operecs quits
- [x] Paste as plain text (Cmd+Shift+V, Edit menu and right-click in text fields)
- [x] "What's new" page after an update (browser://whatsnew, Help → What's New; notes in pages/changelog.json)
- [x] Bookmarks menu in the menu bar listing bookmarks and folders (with icons)
- [x] Favicons stored for bookmarks (bar, menu, manager, new tab)

## To do — nice to have

- [x] Tab groups (named, colored, collapsible, saved)
- [x] Vertical tabs / sidebar layout
- [x] Split view (two tabs side by side)
- [x] Tab hover preview cards
- [x] "Mute site" (all tabs of a site, remembered; tab right-click menu)
- [x] Two-finger swipe back/forward with an arrow
- [x] Command bar actions in the address bar ("clear history", "settings")
- [x] Calculator / unit conversion in suggestions
- [x] Tracker stripping from links (utm_, fbclid, gclid…; Settings → Privacy)
- [x] Cookie banner auto-reject
- [x] Fingerprinting protection
- [x] Privacy stats on the new tab page (trackers blocked; Customize → Privacy stats)
- [x] Screenshot tool (visible area / full page / selection)
- [x] Read aloud
- [x] Translate page (privacy-friendly service)
- [x] Picture-in-picture toolbar button
- [x] Per-site autoplay exceptions
- [x] Energy saver on battery (idle tabs sleep after 10 minutes; Settings → Performance)
- [x] Accent color choice; compact mode
- [x] Customizable toolbar buttons (Settings icon + toggleable Split View, Screenshot, Translate, Read Aloud, Bookmarks, History, Downloads, Profile, Star, Shield, Home via right-click or Settings)
- [x] Tabbed Settings dashboard with card layout and list pagination
- [x] Settings redone: 13 pages, a live window, a drawn keyboard, every single setting findable (2026-12-28)
- [x] Keyboard shortcut customization
- [x] Install a site as an app (PWA windows)
- [x] Websites registering as handlers for link types (`navigator.registerProtocolHandler`)
- [x] Share a single tab when screen sharing
- [x] Client certificate selection
- [x] Workspaces / spaces
- Built-in AI features — dropped by the owner (2026-12-21)
- [x] QR code for the current page
- [x] Encrypted sync — built 2026-10-15 (see "Later" → 7)
- [x] In-window dialogs in Operecs' design instead of system alerts ("Close 5 tabs?", "Leave site?"…) (2026-12-08)
- [x] Save for later: pages to read later, apart from bookmarks; glasses button at the end of the address bar, ⇧⌘L (2026-12-08)
- [x] Reopen a closed window with all its tabs (⌥⇧⌘T; History → Recently Closed) (2026-12-08)
- [x] Dark mode for websites (Settings → Appearance; after a restart) (2026-12-08)
- [x] Keep a site awake, search in Downloads, copy a link without tracking, copy the links of the selected tabs (2026-12-14)
- [x] Web apps as real windows: permissions, menus, find, sign-in, own icon in Launchpad / Start menu (2026-12-14)
- [x] Keep running in the background and start with the computer, for notifications (2026-12-14)
- [x] Notifications list (bell), unread count on the icon, and a bell when a site's request was quietly refused (2026-12-14)
- [x] Restore from the "Export my data" file (2026-12-14)
- [ ] Notifications a site's service worker shows by itself aren't in the list (Electron has no event for them)

## Next

**For the next update (logged 2026-12-22):**

- [x] Real icons for Operecs' own pages, instead of a grey letter ("S" for Settings, "W" for both Welcome and What's new). Its own icon for each: Settings, What's new, Welcome, History, Bookmarks, Downloads, Extensions, Notes, Tasks, Focus, Shortcuts, Import, Privacy, Licenses, Reader, PDF, Screenshot, the error page. Drawn in the app's own icon style, readable at 16 px, light and dark. Show them everywhere a tab's icon shows: top tabs, sidebar and collapsed sidebar, address bar suggestions, launcher, tab previews, history. The letter is drawn in ui/ui.js (`dot.className = 'letter'`)
- [x] About page (`browser://about`): logo, version, Chromium version, check for updates with its result, and links to What's new, Licenses, Privacy, the website and GitHub. Opened from the app menu's "About Operecs" and from Settings; gets its own icon like the others

**UI and UX, one step further (owner, 2026-12-27: "jaw-dropping, both"), in this order**
- [x] Step back (⇧⌘\, a pinch, or the button behind the tabs): every tab as a picture in one room; click, type, flick to close (dragged, or two fingers on the trackpad), right-click for the tab's menu, Quiet the old ones and put them back (2026-12-27, menu and two fingers 2026-12-28)
- [x] One way of moving everywhere: panels grow out of their button and go back into it, tabs glide, the highlight slides (2026-12-27)
- [x] One search box: the address bar, ⌘K, the new tab's box and the launcher are the same thing, with a look at the tab, note or saved page beside it (2026-12-28)
- [x] Finding what's there: a Guide with a moving picture and Try it for every feature, the same cards in What's new, one-time hints, a shelf you can see (2026-12-28)
- [x] A new tab page with life in it: your sites as blocks in the light of the hour, and the dot of the logo among them (2026-12-28)
- [x] The browser's own pages: real icons, no blank flash when they open, slimmer scroll bars (2026-12-28)

**Code review (owner, 2026-12-27)**
- [x] Read all of it, fix what was wrong (list in What's new, v0.31.0), settings and the profile file in modules of their own, checks for all of it
- [ ] Split `main.js` further (about 5,300 lines): context menu, permissions, bookmarks, extensions, profiles each in a file of its own
- [ ] Automatic code checks (lint) on GitHub, and the panel, welcome, Step back and core suites there too

**Picked by the owner, 2026-12-27: "perfect execution, jaw-dropping UI and UX"** (all built 2026-12-28; what is still open about them: `HANDOFF.md`)
- [x] Time machine: a timeline of your tabs and spaces; go back to any moment and bring back one tab or everything
- [x] Trails: history as a map of how you got from page to page
- [x] Live pieces: cut out a part of a page; it stays live on the new tab page or floats over other apps
- [x] Restyle any site: colors, font and spacing with sliders, remembered per site
- [x] Spaces with their own look: color, texture and new tab page, blending as you swipe between them
- [x] Highlighter: highlights stay on the page and are collected in Notes
- [x] Morning paper: saved-for-later pages laid out like a newspaper, offline, read aloud in a row
- [x] Point and fix: on a local site, click what looks wrong and type a note; it goes to Claude Code with a picture (the owner's own Claude, not built-in AI)
- [x] Video tools: any speed, loop a part, save a frame, notes that jump to the moment, skip sponsors
- [x] Split view with up to four pages, in layouts that can be saved
- [x] Shelf: drop pictures, links, text and files at the window's edge, drag them out anywhere
- [x] Pop-up and redirect blocking, per site (2026-12-29)
- [x] Extensions under one button, pinned to the toolbar by choice (2026-12-29)
- [x] Calls in step with the site's own mute, camera and floating window; messengers one column at a time in the side panel (2026-12-29)
- [x] Call mode: one mute key from any app, notifications paused, the call floating
- [x] Safe screen sharing: bookmarks, other tabs and notifications hidden while sharing
- [x] Burner tab: forgets everything when it closes
- [x] Routines: "weekdays at 9, open these tabs and block social media"
- [x] Record and replay: do a task on a site once, repeat it with one key
- [x] Shared spaces: an encrypted space shared by link, tabs changing live for both

**Picked by the owner, 2026-12-25**
- [x] Apps in the side panel: WhatsApp, Spotify, ChatGPT or any site beside the page (⌥⌘A); size presets, a draggable edge, left or right
- [x] Onboarding that shows what Operecs is about: a small floating window, "loud, then quiet", built around 27 live 3D blocks. Closing it skips it for good; Help → Welcome to Operecs brings it back
- [x] Arc: favorites and every space's pinned tabs come along as bookmark folders; every profile of a Chromium browser is found
- [x] Link rules: a site always opens in a chosen space or account
- [x] Volume per tab, 0 to 300%
- [x] Check This Page for developers (⌥⌘X): accessibility, the link's share card, console
- [ ] Copy text from pictures and videos: the owner asked about Windows. The Mac version would come first; Windows has text recognition of its own to use later. Not decided

**Picked by the owner, 2026-12-22**
- [x] Collapsed vertical tabs revised: wider rail, one center line, even margins (2026-12-22)
- [x] Sync: starting and joining answer right away, with progress (2026-12-22)
- [x] Today page on the new tab: today's tasks, recent notes, weather
- [x] Notes: "/" menu (headings, lists, to-dos, code) and @-mentions of tabs and notes
- [x] Focus: block chosen sites for a while; time per site, on this computer only
- [x] Launcher anywhere (⌘⇧Space): tabs, history, notes, commands, new task
- [x] Lighter and faster: startup time and memory

- [x] (2026-12-21) Tasks: "call Anna tomorrow at 3", reminders, linked page, checkboxes in notes (no AI)

**UI overhaul first (owner, 2026-12-21): "extra perfect and super duper clean"**
- [x] Always an empty space in the top bar to drag the window by, however many tabs are open (2026-12-21)
- [x] One spacing scale (4/8/12/16/24), one set of corner sizes and control heights, used everywhere
- [x] New icons: one thin, even line set; the current ones look cartoony
- [x] Compact mode, vertical tabs, both together, sidebar, spaces, groups, split view: each revised
- [x] Menus, popups, dialogs, panels (notes, downloads, media, shield) match each other
- [x] Settings, new tab, history, bookmarks, downloads and error pages
- [x] Hide everything: one shortcut leaves only the page; the bars slide in when you touch the edge
- [x] Top bar softly tinted by the site's color (can be turned off; text stays readable)
- [x] Smooth motion: tabs open, close and move with quick, subtle animation (off with Reduce Motion)
- [x] One popup style everywhere (2026-12-21). Right-click and app menus stay the system's own, which show shortcuts already
- [x] Second opinion from Antigravity: brief in `research/ui-review-brief.md`, its answer in `research/ui-review-antigravity.md`

**Picked by the owner, after the overhaul**
- [x] Peek: Shift-click opens a link in a small window over the page; close it or keep it as a tab
- [x] Two accounts on one site: tabs with their own separate sign-ins
- [x] Tab clean-up: close duplicates, put away tabs untouched for days, get them back any time
- [x] Snooze a tab until later
- [x] Screen recorder: a tab or an area, with your voice
- [x] Draw on screenshots: arrows, text, blur
- [x] Phone to computer: photos, files and copied text through the phone remote

## Later — after 1.0 (from the browser study, 2026-10-11)

Ideas from Rill, Mind Browser, Search, Zephium and Deta Surf, and the things we put off. How each
one works and how we'd build it: `research/browser-study-2026-10.md`. Rough order: the AI layer
first, because most of the rest sits on it.

**1. AI layer** — dropped by the owner 2026-12-21 (too much hassle). The plan and the facts checked are in git: commit "Docs: plan for the helper". AI items further down are dropped with it.

**2. Claude Code and Codex in the browser (Rill)**
- [x] Agent-efficient browser control (like BrowserOS): a local MCP server (`agent.js`) so Claude Code, Codex and other MCP tools drive an Agent window with compact page outlines and refs instead of screenshots (~40x fewer characters than HTML on the test page); Settings → Privacy & Security → AI agents
- [ ] Find your projects from Claude Code and Codex history, no setup
- [ ] ⌘E from any page: ask about the page, or send it to a project as a task; the right project is picked automatically
- [ ] Tasks keep running while you browse: an "At work" tray, a notification when done, a "Today in your projects" list
- [ ] Agents browse in their own tabs without your logins; you can take over
- [ ] Compare up to six tabs in one table; AI tab groups; history you can search by describing a page; projects map; voice (hold a key and speak)

**3. Notes (Deta Surf, Mind, Zephium)**
- [x] Notes beside the page, each a Markdown file you own (edits from other apps show up) (2026-12-19)
- [x] Notes linked to Operecs Satchel pages, both ways (2026-12-19)
- [x] Send highlighted text to a note with its source link (2026-12-19)
- [ ] Smart notes: @-mention tabs, notes and PDFs as context; AI writes in the note; citations jump to the exact spot (page section, PDF page, video time) in split view
- [x] (menu only, 2026-12-22) "/" menu (headings, lists, to-dos, code), suggested questions about the open page, web search inside a note
- [ ] Summarize a page or all open tabs into a note
- [ ] Small generated apps inside notes (Surf's "Surflets": a chart or demo from a sentence)

**4. Work mode and canvas (Zephium)**
- [ ] Browse / Work switch: the window flips between a normal browser and a work space, keeping personal browsing clean
- [ ] Work canvas: describe an outcome; helpers browse in parallel in live tabs you can watch; results (tables, charts, diagrams, plans) stay on the canvas; tabs, files and images can be placed on it
- [ ] Agents that reach past the browser: folders you grant, commands, MCP servers (Linear, Notion, Sentry…), hand coding jobs to Claude Code or Codex
- [ ] Skills: ready-made jobs (research, compare and choose, plan my day, trip planning) and your own
- [ ] Agent Mode roles from Mind: planner, navigator (drives tabs), researcher (with citations), writer, analyst

**5. Built-in tools (Zephium, Mind)**
- Tasks — now in "Next" above.
- [x] Time: time per site (on this Mac only) and focus sessions that block chosen sites (2026-12-22)
- [ ] Launcher anywhere on the desktop (⌘⇧Space): tabs, history, notes, commands, new task
- [x] Command palette in the browser (⌘K): tabs, bookmarks, settings, actions, saved-for-later pages, history (2026-12-08)
- [x] PDF editor: highlight, draw, type, sign (2026-12-19)
- [ ] New tab extras: daily wallpaper, weather, clock, notes; News and Finance pages (optional)

**6. Browsing ideas (Search, Mind)**
- [x] Hide any element on a site, for good (⇧⌘H, then click it) (2026-12-14)
- [x] Video that follows you: leaving a playing tab floats the video above other apps (2026-12-14)
- [x] Swipe between spaces with two fingers, on the tab strip or sidebar (2026-12-14)
- [x] Protection slider: Off / Standard / Strict (Strict adds referrer trimming and WebRTC leak blocking; HTTPS-Only is on already) (2026-12-14)
- [x] Sleeping tabs give their memory back, and sleep sooner when memory is short (2026-12-14)
- [ ] Lighter and faster: smaller download. (Search is 6 MB because it uses the Mac's own WebKit instead of carrying Chromium; matching that means a native WebKit edition, a rewrite — a decision, not a task)

**7. Put off earlier**
- [x] Encrypted sync of settings, bookmarks, history, open tabs, addresses, site settings and the extension list (Settings → Sync; server at https://browser.operecs.com)
- [x] Send a tab to another device (tab or page right-click → Send to Device; 2026-12-08)
- [ ] Sync on phones
- [x] Phone remote (2026-12-14): media, tabs, volume and opening links from a phone's browser, from anywhere, end-to-end encrypted (Settings → Phone remote; https://remote.operecs.com)
- [x] Turn the computer off from the phone: shut down, restart, sleep, lock; now, after a time, at a time, or when the video ends (2026-12-14)
- [x] Phone remote: touchpad and keyboard (for the page in front, or the whole computer when turned on); the computer's own volume (exact on the Mac, steps on Windows) (2026-12-16)
- [x] Phone remote: a Browser / Player switch, so one page controls Operecs Player too, turning its computer off included (2026-12-28; the player's own side is in its repository)
- [x] Mobile view: see a page as it looks on a phone or tablet (device sizes, touch, user agent, rotate) — Device Mode, 2026-12-08
- [x] Several devices side by side with mirrored scrolling, clicks and typing (device bar → +, up to four; 2026-12-08)
- [x] Import bookmarks, history and sign-ins (cookies) from Chrome/Arc/Brave/Edge/Vivaldi, Firefox and Safari without exporting a file first (browser://import; 2026-12-08). Arc's favorites and spaces too, and every profile (2026-12-25)

**8. Website**
- [x] A landing page (`website/`, 2026-11-01): hero with download buttons, the browser window drawn in HTML, numbered feature panels, privacy, shortcuts, closing download section
- [x] Hosted at https://browser.operecs.com (2026-11-02), with a Changes page built from the changelog

## Blocked — needs a paid account or a provider

- [ ] Developer ID signing + notarization (removes "Open Anyway"; needs the $99/yr Apple Developer Program)
- [ ] Passkeys / Touch ID / security keys (needs Developer ID + entitlements)
- [ ] iCloud Passwords extension on Windows: our own launcher finds Apple's helper (2026-12-29); to be tried on the owner's PC
- [x] iCloud Passwords on the Mac through macOS's own picker (2026-12-22; the picker still has to be tried by a person). Apple's own extension: needs Developer ID, then a pull request to Apple's public browser list, then a macOS update
- [ ] Netflix / Disney+ (DRM): castlabs Electron with Widevine is in (2026-10-23, `scripts/drm-test.js`); Netflix-class services also need the VMP signature, waiting for the owner's free EVS account (`~/.browser-release/evs/bin/python -m castlabs_evs.account signup`)
- [x] Phishing and malware warnings — done 2026-12-08 with free lists (OpenPhish, PhishTank, URLhaus) checked on the Mac; Google Safe Browsing itself (Web Risk) stays paid
- [ ] Later: opt-in crash reporting (Sentry). Built in and hidden (Settings → Privacy, off by default); needs a Sentry project's DSN in `SENTRY_DSN` (main.js). Parked by the owner 2026-10-23

## Parked until we go public

- [ ] Windows: installer, updates and Default-apps registration exist and pass CI, never used by a person; code signing
- [ ] Linux: AppImage/.deb exist and pass CI; Ubuntu 24.04 sandbox note, Flatpak/rpm, package repositories
- [ ] Intel Macs: x64 build exists, never run
- [ ] Other languages: Arabic (with right-to-left) exists in `locales/ar.json`; more languages
- [ ] Listings: Homebrew (own tap: ezzeldinzozz-svg/homebrew-operecs), winget, Microsoft Store — files ready in `packaging/` (see its README); publishing waits on the owner (own Homebrew tap repo, winget PR, Partner Center account). Official Homebrew needs notarization
- [x] Trademark check for the name (2026-10-10, `research/trademark-check.md`: no "Operecs" mark in USPTO or WIPO; closest is openECS, class 7/9)
- [x] Terms of use (`TERMS.md`, linked from `browser://licenses` and the README)

## Won't do

- Built-in password manager, password generator (password-manager extensions do this)
- Cast / AirPlay (no Chromecast support in Electron)
- Watching a page for changes (owner, 2026-12-25)

---

## Done

**Browsing:** tabs (pin, mute, drag to reorder, multi-select, drag out to a new window or into
another window, sleeping tabs), private windows, address bar with suggestions from history,
bookmarks, open tabs and (opt-in) the search engine, keyword search and custom engines, find in
page, zoom, reader mode, form resubmit warning, "Leave site?" on closing tabs, session restore,
reopen closed tabs, History menu with recently closed / visited, apps in the side panel, link rules.

**Bookmarks, history, downloads:** bookmarks bar and manager with folders, import of bookmarks, history and
sign-ins from Chrome/Arc/Brave/Edge/Vivaldi, Firefox and Safari (browser://import) or an HTML file, export;
history grouped by day with search; downloads panel and page, insecure-download blocking, "download multiple files" prompt; export
all data.

**Privacy & security:** ad and tracker blocking with a details popup, third-party cookie blocking,
Global Privacy Control, HTTPS-Only, secure DNS, proxy settings, per-site permissions with defaults,
quiet notification prompts, cookies and site data manager, certificate viewer, lookalike-domain
(IDN) protection, sandboxed tabs, private `browser://` pages, locked-down Electron.

**Media & devices:** media button for playing tabs, volume per tab (up to 300%), camera/mic/screen indicators, screen sharing
picker, picture in picture, autoplay setting, device chooser (USB, HID, Serial, Bluetooth).

**Mac:** tabs in the title bar, Share menu, Handoff, Look Up / Speech / Emoji in the context menu,
notifications that open their tab.

**Extensions:** Chrome Web Store install, toolbar buttons, turn on/off, hide buttons, remove.

**Look & settings:** Operecs design (dark/light/system theme, private window frame, page card),
an onboarding on the first run (a small window over the browser; Help → Welcome to Operecs), a guide to every feature (Help → Guide), settings with search, spellcheck with custom dictionary, website languages,
memory saver and task manager, error pages for offline / not found / certificate / proxy /
Wi-Fi sign-in.

**Updates:** free self-updates signed with our own key, update pill in the toolbar.
