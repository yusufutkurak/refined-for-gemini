window.Midnight = window.Midnight || {};

window.Midnight.setupSplitView = function (modal) {
    const panel = modal.querySelector('.midnight-split');
    const status = panel.querySelector('[role="status"]');
    const buttons = panel.querySelectorAll('button');
    const send = (action, notebookId) => chrome.runtime.sendMessage({
        type: 'midnight-split', action, notebookId
    });

    // Notebook conversations use ordinary /app URLs. Remember only confirmed
    // links for this tab, since Gemini removes them when the sidebar closes.
    const notebooks = new Map();
    const notebookId = path => path?.match(/^\/(?:u\/\d+\/)?notebook\/([a-f0-9-]+)\/?$/i)?.[1];
    function currentNotebook() {
        const path = location.pathname;
        const home = notebookId(path);
        if (home) return home;
        if (!/^\/(?:u\/\d+\/)?app\/[^/]+$/.test(path)) return;
        const active = document.querySelector('bard-sidenav a[aria-current="page"]');
        if (active) {
            const id = notebookId(active.pathname);
            if (id) notebooks.set(path, id);
            else if (active.pathname === path) notebooks.delete(path);
        }
        return notebooks.get(path);
    }

    document.addEventListener('click', event => {
        const link = event.target.closest?.('project-chat-history a[href]');
        const id = notebookId(location.pathname);
        if (link && id && link.origin === location.origin) notebooks.set(link.pathname, id);
    }, true);

    const notebookButton = panel.querySelector('[data-split="notebook"]');
    let split = false;
    function updateNotebook() {
        const hide = split || !currentNotebook();
        if (notebookButton.hidden !== hide) notebookButton.hidden = hide;
    }
    const observer = new MutationObserver(updateNotebook);
    let sidebar;
    window.Midnight.watchNotebookSidebar = () => {
        if (sidebar?.isConnected) return;
        observer.disconnect();
        sidebar = document.querySelector('bard-sidenav');
        if (sidebar) {
            observer.observe(sidebar, {
                childList: true, subtree: true, attributes: true, attributeFilter: ['aria-current']
            });
            updateNotebook();
        }
    };
    window.Midnight.watchNotebookSidebar();

    buttons.forEach(button => button.addEventListener('click', async event => {
        if (!event.isTrusted) return;
        buttons.forEach(b => b.disabled = true);
        try {
            const action = button.dataset.split;
            const notebookId = action === 'notebook' ? currentNotebook() : undefined;
            if (action === 'notebook' && !notebookId) {
                updateNotebook();
                return;
            }
            const result = await send(action, notebookId);
            if (result?.ok) modal.style.display = 'none';
            else status.textContent = result?.error || 'Split View is unavailable.';
        } catch {
            status.textContent = 'Reload this page to reconnect to the extension.';
        } finally {
            buttons.forEach(b => b.disabled = false);
        }
    }));

    return async function refreshSplitView() {
        try {
            const result = await send('status');
            if (!result?.supported) return;
            panel.hidden = false;
            modal.querySelector('[data-target="tab-settings"]').hidden = false;
            split = result.split;
            buttons.forEach(b => b.hidden = (b.dataset.split === 'exit') !== split);
            updateNotebook();
            status.textContent = '';
        } catch {
            panel.hidden = true;
        }
    };
};
