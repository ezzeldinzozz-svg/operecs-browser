'use strict';

// How an update stands, in words (browser://about and Settings → System and about)

function checkedWhen(ts) {
  const mins = Math.round((Date.now() - ts) / 60000);
  if (mins < 1) return 'just now';
  return mins < 60 ? `${mins} min ago` : new Date(ts).toLocaleString();
}

// eslint-disable-next-line no-unused-vars
function updateWords(update) {
  const checked = update.checkedAt ? ` · Last checked ${checkedWhen(update.checkedAt)}` : '';
  const percent = update.progress >= 0 ? `${Math.floor(update.progress * 100)}%` : '';
  return {
    text: {
      idle: 'Checks for updates automatically',
      checking: 'Checking for updates…',
      downloading: `Downloading version ${update.version}… ${percent}`,
      ready: `Version ${update.version} is ready. Restart to finish updating.`,
      none: `You're up to date${checked}`,
      error: `Couldn't check for updates: ${update.error || 'unknown error'}${checked}`,
      unsupported: update.error || "Automatic updates aren't available here.",
    }[update.status] || '',
    action: update.status === 'unsupported' ? '' : update.status === 'ready' ? 'Restart to update' : 'Check for updates',
    busy: update.status === 'checking' || update.status === 'downloading',
  };
}
