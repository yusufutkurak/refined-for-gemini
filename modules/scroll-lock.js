// modules/scroll-lock.js
// MAIN-world content script: prevents Gemini from auto-scrolling on new turns
// when "Keep Scroll Position" is enabled in Settings.

(function () {
    if (window.__midnightScrollLockInstalled) return;
    window.__midnightScrollLockInstalled = true;

    const STORAGE_KEY = 'midnight-keep-scroll-position';
    const CHANGE_EVENT = 'midnight-keep-scroll-position-change';
    const CHAT_SCROLLER_SELECTOR = 'infinite-scroller.chat-history, [data-test-id="chat-history-container"]';
    const TURN_SELECTOR = '.conversation-container, pending-request, user-query, model-response';
    const INPUT_SELECTOR = 'rich-textarea, .ql-editor, [contenteditable="true"]';
    const SEND_BUTTON_SELECTOR = 'button.send-button, .send-button-container, button[aria-label*="Send" i]';
    const INITIAL_SCROLL_MAX_MS = 4000;
    const INITIAL_SCROLL_SETTLE_MS = 350;
    const SUBMIT_GRACE_MS = 10000;

    function readEnabled() {
        try {
            return localStorage.getItem(STORAGE_KEY) === 'true';
        } catch {
            return false;
        }
    }

    function getConversationRoute(pathname) {
        const normalized = String(pathname || '')
            .replace(/^\/u\/\d+(?=\/|$)/, '')
            .replace(/\/+$/, '') || '/';
        if (/^\/app\/[^/]+$/.test(normalized) || /^\/gem\/[^/]+\/[^/]+$/.test(normalized)) {
            return { kind: 'chat', key: normalized };
        }
        return { kind: 'new', key: normalized };
    }

    function isChatAutoScrollTarget(el) {
        if (!el || typeof el.matches !== 'function' || typeof el.closest !== 'function') {
            return false;
        }
        return Boolean(el.closest(CHAT_SCROLLER_SELECTOR) && el.matches(TURN_SELECTOR));
    }

    function isPendingTurn(el) {
        if (!el) return false;
        if (el.tagName === 'PENDING-REQUEST') return true;
        return typeof el.closest === 'function' && Boolean(el.closest('pending-request'));
    }

    let enabled = readEnabled();
    let currentRoute = getConversationRoute(location.pathname);
    let initialScrollAllowed = currentRoute.kind === 'chat';
    let initialScrollDeadline = initialScrollAllowed ? Date.now() + INITIAL_SCROLL_MAX_MS : 0;
    let initialScrollSettleTimer = null;
    let lastSubmitAt = 0;

    function disallowInitialScroll() {
        initialScrollAllowed = false;
        initialScrollDeadline = 0;
        if (initialScrollSettleTimer !== null) {
            clearTimeout(initialScrollSettleTimer);
            initialScrollSettleTimer = null;
        }
    }

    function markSubmitted() {
        lastSubmitAt = Date.now();
        disallowInitialScroll();
    }

    function syncRoute() {
        const next = getConversationRoute(location.pathname);
        if (next.key === currentRoute.key) return;

        const hasPending = typeof document.querySelector === 'function'
            && Boolean(document.querySelector('pending-request'));
        const isNewChatAssignment = currentRoute.kind === 'new'
            && next.kind === 'chat'
            && (hasPending || (Date.now() - lastSubmitAt) < SUBMIT_GRACE_MS);

        currentRoute = next;

        if (next.kind === 'chat' && !isNewChatAssignment) {
            if (initialScrollSettleTimer !== null) {
                clearTimeout(initialScrollSettleTimer);
                initialScrollSettleTimer = null;
            }
            initialScrollAllowed = true;
            initialScrollDeadline = Date.now() + INITIAL_SCROLL_MAX_MS;
        } else {
            disallowInitialScroll();
        }
    }

    function refreshEnabled() {
        enabled = readEnabled();
        if (enabled) disallowInitialScroll();
    }

    window.addEventListener(CHANGE_EVENT, refreshEnabled);
    window.addEventListener('storage', (event) => {
        if (!event.key || event.key === STORAGE_KEY) {
            refreshEnabled();
        }
    });

    if (typeof history !== 'undefined') {
        for (const method of ['pushState', 'replaceState']) {
            if (typeof history[method] === 'function') {
                const orig = history[method];
                history[method] = function (...args) {
                    const result = orig.apply(this, args);
                    syncRoute();
                    return result;
                };
            }
        }
    }
    window.addEventListener('popstate', syncRoute);

    function onManualScrollInteraction(event) {
        if (event && event.isTrusted === false) return;
        const target = event && event.target;
        if (target && typeof target.closest === 'function' && target.closest(CHAT_SCROLLER_SELECTOR)) {
            disallowInitialScroll();
        }
    }

    document.addEventListener('wheel', onManualScrollInteraction, { capture: true, passive: true });
    document.addEventListener('touchmove', onManualScrollInteraction, { capture: true, passive: true });
    document.addEventListener('pointerdown', onManualScrollInteraction, { capture: true, passive: true });

    document.addEventListener('keydown', (event) => {
        if (!event || event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
        const target = event.target;
        if (target && typeof target.closest === 'function' && target.closest(INPUT_SELECTOR)) {
            markSubmitted();
        }
    }, true);

    document.addEventListener('click', (event) => {
        const target = event && event.target;
        if (target && typeof target.closest === 'function' && target.closest(SEND_BUTTON_SELECTOR)) {
            markSubmitted();
        }
    }, true);

    function shouldBlockScrollIntoView(el) {
        syncRoute();
        if (!enabled) return false;
        if (!isChatAutoScrollTarget(el)) return false;

        if (isPendingTurn(el)) {
            markSubmitted();
            return true;
        }

        if (initialScrollAllowed) {
            if (Date.now() <= initialScrollDeadline) {
                if (initialScrollSettleTimer === null) {
                    initialScrollSettleTimer = setTimeout(disallowInitialScroll, INITIAL_SCROLL_SETTLE_MS);
                }
                return false;
            }
            disallowInitialScroll();
        }

        return true;
    }

    if (typeof Element !== 'undefined' && Element.prototype) {
        const origScrollIntoView = Element.prototype.scrollIntoView;
        if (typeof origScrollIntoView === 'function') {
            Element.prototype.scrollIntoView = function (...args) {
                if (shouldBlockScrollIntoView(this)) return;
                return origScrollIntoView.apply(this, args);
            };
        }

        const origScrollIntoViewIfNeeded = Element.prototype.scrollIntoViewIfNeeded;
        if (typeof origScrollIntoViewIfNeeded === 'function') {
            Element.prototype.scrollIntoViewIfNeeded = function (...args) {
                if (shouldBlockScrollIntoView(this)) return;
                return origScrollIntoViewIfNeeded.apply(this, args);
            };
        }
    }
})();
