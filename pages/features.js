'use strict';

// Every feature worth showing, once: the Guide, What's new, the hints and Settings all read it.
//
//   id      also its picture (scenes.js) and its address (browser://guide/#shelf)
//   name    what it's called in the menus
//   line    what it's good for, in one sentence
//   how     how to use it, after it's been opened. {command} becomes that command's keys
//   cmd     the command that opens it (lib/shortcuts.js); none: it starts by itself
//   on      what "Try it" needs in front: 'page' any web page, 'local' a site on this computer; else nothing
//   go      where "Try it" leads when there's no command: a page, or a part of Settings
//   also    other commands that count as having tried it
//   since   the version it arrived in (What's new shows it as a card)
//   news    how its line in changelog.json begins, where that isn't its name

const GUIDE_GROUPS = [
  ['start', 'Start here', 'Five minutes with these and the rest makes sense.'],
  ['keep', 'Keep things', 'For what you’ll want again: later, tomorrow, next month.'],
  ['shape', 'Make pages yours', 'Pages are only a suggestion.'],
  ['room', 'Room for more', 'Several things at once, without the mess.'],
  ['self', 'Let it do the work', 'Set it up once.'],
  ['people', 'Watch, call, share', 'Video, meetings and other people.'],
  ['make', 'For people who make websites', ''],
];

const FEATURES = [
  // ---- start here
  { id: 'search', group: 'start', name: 'One search box', cmd: 'command-palette', since: '0.33.0', also: ['launcher', 'tab-search'],
    line: 'Tabs, history, bookmarks, notes, commands, settings and sums, all in one place.',
    how: 'Press {command-palette} and type a word of what you want. Press Enter right away to go back to the tab you were in. {launcher} opens the same box from any app.' },
  { id: 'new-tab', group: 'start', name: 'New tab page', cmd: 'new-tab', since: '0.35.0', news: 'The new tab page has come alive',
    line: 'Your sites as blocks you can push, and a dot that lives among them.',
    how: 'Press {new-tab} and click a block, or reach it with the Tab key. The ⋯ above a block pins, edits or removes it. Customize, at the bottom of the page, changes the rest.' },
  { id: 'step-back', group: 'start', name: 'Step back', cmd: 'step-back', since: '0.31.0',
    line: 'Every open tab as a picture, all in one room.',
    how: 'Press {step-back}, or pinch the page smaller. Click a picture to go in, type to find one, flick it up to close it, right-click it for its tab’s menu.' },
  { id: 'shelf', group: 'start', name: 'Shelf', cmd: 'shelf', since: '0.32.0',
    line: 'A place at the edge of the window for things on their way somewhere.',
    how: 'Drag a picture, link, text or file to the right edge and let go. Later, drag it out into any page, folder or app. {shelf} opens it, and so does the handle at the edge.' },
  { id: 'side-apps', group: 'start', name: 'Apps beside your page', cmd: 'side-apps', since: '0.30.0', news: 'Apps in the side panel',
    line: 'WhatsApp, Spotify, ChatGPT or any other site, always one key away.',
    how: 'Press {side-apps} and choose one. Drag its edge to make it wider; it stays open while you change tabs.' },

  // ---- keep things
  { id: 'save-later', group: 'keep', name: 'Save for later', cmd: 'save-later', on: 'page',
    line: 'Pages to read when there’s time, apart from your bookmarks.',
    how: 'Press {save-later} on a page, or click the glasses at the end of the address. The pages stay readable without a connection.' },
  { id: 'paper', group: 'keep', name: 'Morning paper', cmd: 'paper', since: '0.32.0',
    line: 'The pages you saved for later, laid out like a newspaper.',
    how: 'Save a few pages with {save-later}, then open the paper with {paper}. It reads just as well offline.' },
  { id: 'highlight', group: 'keep', name: 'Highlighter', cmd: 'highlight', on: 'page', since: '0.32.0',
    line: 'Mark text on any page. It’s still there when you come back.',
    how: 'Press {highlight} and go over the text. Click a mark to add a note or change its color. Notes collects all of them.' },
  { id: 'notes', group: 'keep', name: 'Notes', cmd: 'notes',
    line: 'A notebook beside whatever you’re reading.',
    how: 'Press {notes}. Type / for headings, lists and to-dos, and @ to link a tab or another note. {note-selection} adds what you selected on the page.' },
  { id: 'tasks', group: 'keep', name: 'Tasks', cmd: 'new-task', since: '0.29.0', news: 'Today on the new tab',
    line: 'Write it the way you’d say it, and be reminded in time.',
    how: 'Press {new-task} and write “call Anna tomorrow at 3”. Your tasks for today are on the new tab page.' },
  { id: 'screenshot', group: 'keep', name: 'Draw on a screenshot', cmd: 'screenshot', on: 'page',
    line: 'Take a picture of the page, then point, write or blur on it.',
    how: 'Press {screenshot}. Add arrows, text and blur, then copy or save it.' },
  { id: 'time-machine', group: 'keep', name: 'Time machine', cmd: 'time-machine', since: '0.32.0',
    line: 'Your tabs as they were yesterday, or at any other moment.',
    how: 'Press {time-machine} and drag along the timeline. Click a tab to bring it back, or bring back everything.' },
  { id: 'trails', group: 'keep', name: 'Trails', cmd: 'trails', since: '0.32.0', news: 'Time machine and Trails',
    line: 'How did I get to this page? A map of the way.',
    how: 'Press {trails}. Every line is a link you followed; click any stop to open it again.' },

  // ---- make pages yours
  { id: 'cut-piece', group: 'shape', name: 'Live pieces', cmd: 'cut-piece', on: 'page', since: '0.32.0',
    line: 'Cut a score, a price or a timer out of a page, and it keeps running.',
    how: 'Press {cut-piece} and click the part you want. Keep it on the new tab page, or let it float over all your apps.' },
  { id: 'restyle', group: 'shape', name: 'Restyle a site', cmd: 'restyle', on: 'page', since: '0.32.0', news: 'Restyle any site',
    line: 'Other colors, other type, more space. For that site, for good.',
    how: 'Press {restyle} and move the sliders. Hold the eye to compare it with the page as it was.' },
  { id: 'hide-element', group: 'shape', name: 'Hide something', cmd: 'hide-element', on: 'page',
    line: 'Click what annoys you on a page and it never comes back.',
    how: 'Press {hide-element} and click it. Settings → Privacy lists what you hid, to show it again.' },
  { id: 'reader', group: 'shape', name: 'Reader', cmd: 'reader', on: 'page',
    line: 'Only the article, in type that’s good to read.',
    how: 'Press {reader} on an article, and again to go back.' },
  { id: 'hide-bars', group: 'shape', name: 'Only the page', cmd: 'hide-bars', on: 'page',
    line: 'Toolbar and tabs step aside.',
    how: 'Press {hide-bars}, and again to bring them back. At the top edge they come out by themselves.' },

  // ---- room for more
  { id: 'arrange', group: 'room', name: 'Up to four pages at once', cmd: 'arrange', on: 'page', since: '0.32.0', also: ['split-view'], news: 'Up to four pages',
    line: 'Two side by side, or four in any arrangement.',
    how: '{split-view} puts two tabs side by side. {arrange} lets you choose the arrangement and keep it for next time.' },
  { id: 'space-look', group: 'room', name: 'Spaces with a look', go: 'browser://newtab/#look', since: '0.32.0', news: 'Spaces with their own look',
    line: 'Work, home, a trip: each with its own tabs and its own color.',
    how: 'Click the space’s name beside the tabs to make a new one or switch. In the same menu, “Look of…” gives it a color, a texture or your own picture.' },
  { id: 'peek', group: 'room', name: 'Peek',
    line: 'Look at a link without leaving the page.',
    how: 'Hold ⇧ and click a link. It opens in a small window over the page: close it, or keep it as a tab.' },
  { id: 'burner-tab', group: 'room', name: 'Burner tab', cmd: 'burner-tab', since: '0.32.0',
    line: 'A tab that forgets everything when it closes.',
    how: 'Press {burner-tab}. Sign in, look around, close it: no history, no cookies, nothing left.' },

  // ---- let it do the work
  { id: 'routines', group: 'self', name: 'Routines', cmd: 'routines', since: '0.32.0',
    line: 'At nine on weekdays, open these and close those.',
    how: 'Press {routines} and choose the pages, the sites to keep away, and the time. It says what it did, and you can undo it.' },
  { id: 'record-task', group: 'self', name: 'Record and repeat', cmd: 'record-task', on: 'page', since: '0.32.0', news: 'Record and replay',
    line: 'Do it once on a site. After that it’s one key.',
    how: 'Press {record-task}, do the task, and press it again. Give it a number and {replay-1} repeats it. It stops before anything is sent.' },
  { id: 'focus', group: 'self', name: 'Focus', cmd: 'focus', since: '0.29.0',
    line: 'Keep the sites that eat your day away for a while.',
    how: 'Choose the sites and for how long. It can also count how long you spend on each site, on this computer only.' },
  { id: 'link-rules', group: 'self', name: 'Link rules', go: 'browser://settings/#link-rules', since: '0.30.0',
    line: 'Figma always in Work, whatever you clicked it in.',
    how: 'In Settings → Tabs, name a site and the space or account it belongs to. From then on its links go there.' },

  // ---- watch, call, share
  { id: 'popups', group: 'start', name: 'No spam pop-ups', go: 'browser://settings/#perm-defaults', since: '0.36.4', news: 'Spam pop-ups and redirects are stopped',
    line: 'Windows you didn’t ask for don’t open, and pages can’t send you off to an ad.',
    how: 'It works by itself. When something was stopped, a small icon with a number stands at the end of the address bar: click it to open the page after all, or to allow or block all pop-ups of that site.' },
  { id: 'extensions', group: 'start', name: 'Extensions in one place', go: 'browser://extensions/', since: '0.36.4', news: 'Extensions are under the Extensions button now',
    line: 'All your extensions under one button, and only the ones you want beside it.',
    how: 'Click the Extensions button in the toolbar, then an extension to use it. The pin keeps its own button in the toolbar.' },
  { id: 'video-tools', group: 'people', name: 'Video tools', cmd: 'video-tools', on: 'page', since: '0.32.0',
    line: 'Loop a hard part, slow it down, keep the moment.',
    how: 'Press {video-tools} on a page with a video. L repeats a part. Notes you add remember the moment, and lead back to it.' },
  { id: 'share-space', group: 'people', name: 'Shared spaces', cmd: 'share-space', since: '0.32.0',
    line: 'The same tabs on two computers, live.',
    how: 'Press {share-space} and send the link. You see who is on which page. Only people with the link can read it; the server can’t.' },
  { id: 'call-mute', group: 'people', name: 'Call mode', go: 'browser://settings/#call-mode', since: '0.32.0', also: ['call-mute'],
    line: 'One key to mute yourself, from any app.',
    how: 'It starts by itself when a page uses the microphone. {call-mute} mutes you anywhere, notifications wait, and the call floats when you leave its tab.' },
  { id: 'safe-sharing', group: 'people', name: 'Safe screen sharing', go: 'browser://settings/#safe-sharing', since: '0.32.0', news: 'Call mode and safe screen sharing',
    line: 'Nobody in the meeting sees your other tabs.',
    how: 'It starts by itself. While a page sees your screen, other tabs, bookmarks, suggestions and notifications are covered.' },
  { id: 'phone-remote', group: 'people', name: 'Phone remote', cmd: 'phone-remote',
    line: 'Your phone plays, pauses, changes tabs and turns the computer off.',
    how: 'Turn it on, point the phone’s camera at the code, and choose Allow. There’s nothing to install.' },

  // ---- for people who make websites
  { id: 'point', group: 'make', name: 'Point and fix', cmd: 'point', on: 'local', since: '0.32.0',
    line: 'Click what looks wrong on your own site, and Claude Code changes it.',
    how: 'On a site that runs on this computer, press {point}, click the spot and say what should change. It goes to your own Claude Code, with a picture.' },
  { id: 'device-mode', group: 'make', name: 'Phones and tablets', cmd: 'device-mode', on: 'page',
    line: 'The page as it looks on a phone, or on four devices at once.',
    how: 'Press {device-mode} and choose a device. The + adds another beside it: scrolling, clicks and typing happen on all of them.' },
  { id: 'page-check', group: 'make', name: 'Check this page', cmd: 'page-check', on: 'page', since: '0.30.0', news: 'Check This Page',
    line: 'Accessibility, how the link looks when it’s shared, and the console.',
    how: 'Press {page-check}. Each problem leads to its spot on the page.' },
];

if (typeof module !== 'undefined') module.exports = { FEATURES, GUIDE_GROUPS };
