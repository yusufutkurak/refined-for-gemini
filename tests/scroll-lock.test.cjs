const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

const SOURCE = fs.readFileSync(require.resolve('../modules/scroll-lock.js'), 'utf8');

function createEnv(options = {}) {
    let now = options.startTime ?? 10000;
    const store = new Map(Object.entries(options.storage || {}));
    const windowListeners = new Map();
    const documentListeners = new Map();
    const timers = new Map();
    let nextTimerId = 1;
    let hasPendingInDom = false;

    const location = { pathname: options.pathname ?? '/app' };

    const scrollIntoViewCalls = [];
    const scrollIntoViewIfNeededCalls = [];

    function Element() {}
    Element.prototype.scrollIntoView = function (...args) {
        scrollIntoViewCalls.push({ el: this, args });
    };
    Element.prototype.scrollIntoViewIfNeeded = function (...args) {
        scrollIntoViewIfNeededCalls.push({ el: this, args });
    };

    function makeElement({ tagName = 'DIV', classes = [], inChatHistory = true, isPending = false, isInput = false, isSendBtn = false } = {}) {
        const el = Object.create(Element.prototype);
        el.tagName = tagName.toUpperCase();
        el.matches = (selector) => selector.split(',').some((part) => {
            const s = part.trim();
            if (s.startsWith('.')) return classes.includes(s.slice(1));
            return s.toUpperCase() === el.tagName;
        });
        el.closest = (selector) => {
            if (selector.includes('chat-history') && inChatHistory) return {};
            if (selector.includes('pending-request') && (isPending || el.tagName === 'PENDING-REQUEST')) return el;
            if (selector.includes('rich-textarea') && isInput) return el;
            if (selector.includes('send-button') && isSendBtn) return el;
            return null;
        };
        return el;
    }

    const window = {
        addEventListener(type, fn) {
            if (!windowListeners.has(type)) windowListeners.set(type, []);
            windowListeners.get(type).push(fn);
        },
        dispatchEvent(event) {
            for (const fn of windowListeners.get(event.type) || []) fn(event);
        }
    };

    const document = {
        addEventListener(type, fn) {
            if (!documentListeners.has(type)) documentListeners.set(type, []);
            documentListeners.get(type).push(fn);
        },
        dispatch(type, event) {
            for (const fn of documentListeners.get(type) || []) fn(event);
        },
        querySelector(selector) {
            if (selector === 'pending-request') return hasPendingInDom ? {} : null;
            return null;
        }
    };

    const history = {
        pushState(_state, _title, url) {
            if (typeof url === 'string') location.pathname = url;
        },
        replaceState(_state, _title, url) {
            if (typeof url === 'string') location.pathname = url;
        }
    };

    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => { store.set(k, String(v)); }
    };

    const DateProxy = { now: () => now };

    const setTimeoutFn = (fn, ms) => {
        const id = nextTimerId++;
        timers.set(id, { fn, runAt: now + ms });
        return id;
    };
    const clearTimeoutFn = (id) => {
        timers.delete(id);
    };

    const context = {
        window,
        document,
        location,
        history,
        localStorage,
        Element,
        Date: DateProxy,
        setTimeout: setTimeoutFn,
        clearTimeout: clearTimeoutFn
    };

    vm.runInNewContext(SOURCE, context);

    return {
        context,
        window,
        document,
        location,
        history,
        localStorage,
        Element,
        makeElement,
        scrollIntoViewCalls,
        scrollIntoViewIfNeededCalls,
        setHasPending(v) { hasPendingInDom = v; },
        advanceTime(ms) {
            now += ms;
            for (const [id, timer] of [...timers.entries()]) {
                if (timer.runAt <= now) {
                    timers.delete(id);
                    timer.fn();
                }
            }
        }
    };
}

test('disabled by default: scrollIntoView passes through', () => {
    const env = createEnv({ pathname: '/app/abc' });
    const pending = env.makeElement({ tagName: 'PENDING-REQUEST', classes: ['conversation-container'], isPending: true });
    const turn = env.makeElement({ tagName: 'DIV', classes: ['conversation-container'] });

    pending.scrollIntoView({ block: 'start', behavior: 'smooth' });
    turn.scrollIntoView({ block: 'start', behavior: 'auto' });

    assert.equal(env.scrollIntoViewCalls.length, 2);
});

test('enabled blocks pending-request and settled conversation turns in chat history', () => {
    const env = createEnv({
        pathname: '/app',
        storage: { 'midnight-keep-scroll-position': 'true' }
    });
    const pending = env.makeElement({ tagName: 'PENDING-REQUEST', classes: ['conversation-container'], isPending: true });
    const turn = env.makeElement({ tagName: 'DIV', classes: ['conversation-container'] });

    pending.scrollIntoView({ block: 'start', behavior: 'smooth' });
    turn.scrollIntoView({ block: 'start', behavior: 'auto' });
    turn.scrollIntoViewIfNeeded();

    assert.equal(env.scrollIntoViewCalls.length, 0);
    assert.equal(env.scrollIntoViewIfNeededCalls.length, 0);
});

test('elements outside chat history or non-turn elements are never blocked', () => {
    const env = createEnv({
        pathname: '/app',
        storage: { 'midnight-keep-scroll-position': 'true' }
    });
    const sidebarItem = env.makeElement({ tagName: 'DIV', classes: ['conversation-container'], inChatHistory: false });
    const innerCode = env.makeElement({ tagName: 'PRE', classes: ['code-block'], inChatHistory: true });

    sidebarItem.scrollIntoView();
    innerCode.scrollIntoView();

    assert.equal(env.scrollIntoViewCalls.length, 2);
});

test('live toggle via CustomEvent and storage event updates blocking immediately', () => {
    const env = createEnv({ pathname: '/app' });
    const turn = env.makeElement({ tagName: 'DIV', classes: ['conversation-container'] });

    turn.scrollIntoView();
    assert.equal(env.scrollIntoViewCalls.length, 1);

    env.localStorage.setItem('midnight-keep-scroll-position', 'true');
    env.window.dispatchEvent({ type: 'midnight-keep-scroll-position-change' });
    turn.scrollIntoView();
    assert.equal(env.scrollIntoViewCalls.length, 1);

    env.localStorage.setItem('midnight-keep-scroll-position', 'false');
    env.window.dispatchEvent({ type: 'storage', key: 'midnight-keep-scroll-position' });
    turn.scrollIntoView();
    assert.equal(env.scrollIntoViewCalls.length, 2);
});

test('switching to an existing chat allows initial scroll, then locks after settle or manual scroll', () => {
    const env = createEnv({
        pathname: '/app/aaa',
        storage: { 'midnight-keep-scroll-position': 'true' }
    });
    const turn = env.makeElement({ tagName: 'DIV', classes: ['conversation-container'] });

    // Initial load on /app/aaa allows first scrollIntoView
    turn.scrollIntoView();
    assert.equal(env.scrollIntoViewCalls.length, 1);

    // After settle window (350ms), subsequent calls are blocked
    env.advanceTime(400);
    turn.scrollIntoView();
    assert.equal(env.scrollIntoViewCalls.length, 1);

    // Switching to another existing chat re-enables initial scroll
    env.history.pushState({}, '', '/app/bbb');
    turn.scrollIntoView();
    assert.equal(env.scrollIntoViewCalls.length, 2);

    // Manual wheel interaction inside chat history immediately locks
    env.document.dispatch('wheel', { isTrusted: true, target: turn });
    turn.scrollIntoView();
    assert.equal(env.scrollIntoViewCalls.length, 2);
});

test('submitting first prompt on /app -> /app/newId stays locked', () => {
    const env = createEnv({
        pathname: '/app',
        storage: { 'midnight-keep-scroll-position': 'true' }
    });
    const pending = env.makeElement({ tagName: 'PENDING-REQUEST', classes: ['conversation-container'], isPending: true });
    const turn = env.makeElement({ tagName: 'DIV', classes: ['conversation-container'] });

    pending.scrollIntoView({ block: 'start', behavior: 'smooth' });
    env.setHasPending(true);
    env.history.replaceState({}, '', '/app/new-chat-123');
    env.setHasPending(false);

    turn.scrollIntoView({ block: 'start', behavior: 'auto' });
    assert.equal(env.scrollIntoViewCalls.length, 0);
});

test('idempotency: evaluating scroll-lock.js twice does not double-wrap scrollIntoView', () => {
    const env = createEnv({ pathname: '/app' });
    const wrappedOnce = env.Element.prototype.scrollIntoView;
    vm.runInNewContext(SOURCE, env.context);
    assert.equal(env.Element.prototype.scrollIntoView, wrappedOnce);
});
