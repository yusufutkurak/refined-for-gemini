window.Midnight = window.Midnight || {};

window.Midnight.setupSplitView = function (modal) {
    const panel = modal.querySelector('.midnight-split');
    const status = panel.querySelector('[role="status"]');
    const buttons = panel.querySelectorAll('button');
    const send = action => chrome.runtime.sendMessage({ type: 'midnight-split', action });

    buttons.forEach(button => button.addEventListener('click', async event => {
        if (!event.isTrusted) return;
        buttons.forEach(b => b.disabled = true);
        try {
            const result = await send(button.dataset.split);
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
            buttons.forEach(b => b.hidden = (b.dataset.split === 'exit') !== result.split);
            status.textContent = result.split ? 'Exiting keeps both tabs open.' :
                'Open Gemini beside this tab in the same window.';
        } catch {
            panel.hidden = true;
        }
    };
};
