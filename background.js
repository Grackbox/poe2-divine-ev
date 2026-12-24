// Self-reload after an update on disk (update.bat): once a minute, read the manifest from the
// extension's folder and reload when its version differs from the running one.
const check = async () => {
  try {
    const m = await (await fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' })).json();
    if (m.version && m.version !== chrome.runtime.getManifest().version) chrome.runtime.reload();
  } catch (e) { /* a half-written manifest: try again next minute */ }
};
chrome.alarms.create('divine-ev-update', { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener(a => { if (a.name === 'divine-ev-update') check(); });
check();
