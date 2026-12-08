# Recent browsers and developer browsers (2026-12-08)

A quick web search, not hands-on testing. Sources are mostly vendor pages and review sites, and some
of their dates disagree, so check a vendor's own page before relying on a detail.

## Developer browsers

| Browser | What makes it special | Idea for Operecs |
|---|---|---|
| **Polypane** (paid, v32 on 2026-11-18) | Many viewports side by side, scrolling and clicking in sync; accessibility audits; meta/SEO and social previews; new: automation and a WebMCP panel | Several devices side by side in device mode; an accessibility/meta panel; our MCP server (`agent.js`) already overlaps "automation" |
| **Sizzy** (paid) | Every device side by side, isolated sessions per project, debugging tools, terminals and coding agents in one window | Per-project workspaces with their own sessions (we have workspaces, not separate sessions) |
| **Responsively** (free, open source) | Mirrored multi-device preview, synced interactions | Same as above, the free baseline |
| **Yalqen** (Product Hunt) | Open-source Arc alternative for developers: project spaces, split views, extensions | We already have spaces, split view and extensions |

## Recent general and AI browsers

| Browser | What makes it special |
|---|---|
| **Perplexity Comet** | Research-first; an agent that fills forms, writes emails, books things |
| **Opera Neon / WebAI** | AI as the main way to drive the browser, not a sidebar |
| **Brave (Leo agentic browsing)** | The agent browses in an isolated profile without your cookies and logins; encrypted AI chats |
| **Chrome + Gemini auto browse** | Navigates, fills forms, compares products (paid Google AI plans) |
| **Dia** (The Browser Company) | Chat about your tabs; Arc's successor. Arc is being shut down (December 2026) |
| **Samsung Browser for Windows** | Released 2026-03; "Ask AI" on Android |

## What this means for Operecs

- Already ahead or level: agent browsing in a separate profile without your logins (`agent.js`, the same idea Brave shipped), split view, spaces, vertical tabs, command palette, built-in device mode (2026-12-08).
- Arc shutting down is an opening: Arc users want spaces, vertical tabs, a command bar and a clean look, which we have. A one-click "import from Arc" (bookmarks/pinned tabs/spaces) would be worth building.
- Developer features worth doing next, in rough order:
  1. Several devices side by side in device mode, with scrolling and clicks mirrored (Polypane/Responsively's core).
  2. A developer panel for the open page: accessibility issues, meta tags and social previews, console errors at a glance.
  3. Per-project workspaces with separate sessions (log in as two users at once).
  4. localhost niceties: auto-reload on file change, open the matching project in the editor, a "dev server" badge on localhost tabs.

Sources: https://polypane.app/, https://sizzy.co/blog/polypane-vs-sizzy-vs-responsively, https://sizzy.co/,
https://www.producthunt.com/categories/web-browsers, https://en.wikipedia.org/wiki/Arc_(web_browser),
https://developer.chrome.com/blog/new-in-devtools-october-2026, https://nohacks.co/blog/agentic-browser-landscape-2026,
https://toolfolio.com/articles/best-ai-browsers-compared-comet-dia-aside-ego-and-what-replaced-chatgpt-atlas,
https://www.techrepublic.com/article/news-best-ai-browsers-2026/, https://en.wikipedia.org/wiki/Samsung_Browser
