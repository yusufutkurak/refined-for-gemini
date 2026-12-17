const pendingSplits = new Set();

async function handleSplit(action, sender) {
    const tabs = chrome.tabs;
    const tab = sender.tab;
    if (!tab || sender.frameId !== 0 || sender.origin !== 'https://gemini.google.com' ||
        !tabs.createSplit || !tabs.unsplit) return { supported: false };

    const split = Number.isInteger(tab.splitViewId) && tab.splitViewId >= 0;
    if (action === 'status') return { supported: true, split };
    if (pendingSplits.has(tab.id)) return { error: 'Please wait for the current action.' };

    pendingSplits.add(tab.id);
    try {
        if (action === 'exit' && split) {
            await tabs.unsplit(tab.splitViewId);
        } else if (!split && (action === 'current' || action === 'new')) {
            const url = new URL(sender.url);
            if (url.origin !== 'https://gemini.google.com') return { supported: false };
            if (action === 'new') {
                const account = url.pathname.match(/^\/u\/\d+(?=\/)/);
                url.pathname = (account?.[0] || '') + '/app';
                url.search = '';
                url.hash = '';
            }
            await tabs.create({
                windowId: tab.windowId, index: tab.index + 1, pinned: tab.pinned,
                splitWithTabId: tab.id, url: url.href
            });
        } else {
            return { error: 'Split View changed. Reopen Settings to refresh.' };
        }
        return { ok: true };
    } finally {
        pendingSplits.delete(tab.id);
    }
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (message?.type !== 'midnight-split') return;
    handleSplit(message.action, sender).then(respond, () => respond({
        error: 'Chrome could not change Split View. Check the tab and try again.'
    }));
    return true;
});
