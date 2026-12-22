const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

function setup() {
    let listener;
    const calls = [];
    const tabs = {
        createSplit() {},
        async create(options) { calls.push(options); },
        async unsplit(id) { calls.push(id); }
    };
    const chrome = { tabs, runtime: { onMessage: { addListener(fn) { listener = fn; } } } };
    vm.runInNewContext(fs.readFileSync(require.resolve('../modules/split-worker.js'), 'utf8'), { chrome, URL });
    const sender = {
        frameId: 0, origin: 'https://gemini.google.com',
        url: 'https://gemini.google.com/u/1/app/abc?example=1#here',
        tab: { id: 10, windowId: 5, index: 2, pinned: false, splitViewId: -1 }
    };
    const send = (action, notebookId) => new Promise(resolve => listener({ type: 'midnight-split', action, notebookId }, sender, resolve));
    return { calls, sender, send, tabs };
}

test('new chats use the adjacent tab and preserve the account', async () => {
    const { calls, send, sender } = setup();
    assert.equal((await send('status')).split, false);
    assert.ok((await send('current')).error);
    await send('new');
    assert.deepEqual({ ...calls[0] }, {
        url: 'https://gemini.google.com/u/1/app', index: 3, windowId: 5, pinned: false, splitWithTabId: 10
    });
    sender.url = 'https://gemini.google.com/app/abc';
    await send('new');
    assert.equal(calls[1].url, 'https://gemini.google.com/app');
});

test('exit uses the actual split and keeps both tabs', async () => {
    const { calls, send, sender } = setup();
    sender.tab.splitViewId = 0;
    assert.equal((await send('status')).split, true);
    assert.ok((await send('new')).error);
    await send('exit');
    assert.deepEqual(calls, [0]);
});

test('unsupported APIs, other origins and subframes cannot open tabs', async () => {
    const { calls, send, sender, tabs } = setup();
    sender.frameId = 1;
    await send('new');
    sender.frameId = 0;
    sender.origin = 'https://example.org';
    await send('new');
    sender.origin = 'https://gemini.google.com';
    delete tabs.createSplit;
    assert.equal((await send('new')).supported, false);
    assert.equal(calls.length, 0);
});

test('concurrent requests are ignored and Chrome errors allow retry', async () => {
    const { calls, send, tabs } = setup();
    await Promise.all([send('new'), send('new')]);
    assert.equal(calls.length, 1);
    const create = tabs.create;
    tabs.create = async () => { throw Error(); };
    assert.ok((await send('new')).error);
    tabs.create = create;
    assert.ok((await send('new')).ok);
});

test('notebook chats stay in the same account and require a notebook ID', async () => {
    const { calls, send } = setup();
    const id = '12345678-1234-1234-1234-123456789abc';
    await send('notebook', id);
    assert.equal(calls[0].url, 'https://gemini.google.com/u/1/notebook/' + id);
    assert.ok((await send('notebook')).error);
    assert.ok((await send('notebook', '../app')).error);
    assert.equal(calls.length, 1);
});

test('only confirmed notebook chats show the extra action, even after closing the sidebar', async () => {
    const id = '12345678-1234-1234-1234-123456789abc';
    const location = { pathname: '/app/normal' };
    const buttons = ['new', 'notebook', 'exit'].map(split => ({
        dataset: { split }, addEventListener() {}
    }));
    const panel = {
        querySelectorAll: () => buttons,
        querySelector: selector => selector.includes('notebook') ? buttons[1] : {}
    };
    let active = null;
    const document = { addEventListener() {}, querySelector: () => active };
    const window = {};
    let split = false;
    const chrome = { runtime: { sendMessage: async () => ({ supported: true, split }) } };
    class MutationObserver { disconnect() {} }
    vm.runInNewContext(fs.readFileSync(require.resolve('../modules/split-view.js'), 'utf8'),
        { document, location, window, chrome, MutationObserver });
    const refresh = window.Midnight.setupSplitView({ querySelector: () => panel });
    async function check(...expected) {
        await refresh();
        assert.deepEqual(buttons.filter(b => !b.hidden).map(b => b.dataset.split), expected);
    }
    await check('new');
    location.pathname = '/notebook/' + id;
    await check('new', 'notebook');
    location.pathname = '/app/from-notebook';
    active = { pathname: '/notebook/' + id };
    await check('new', 'notebook');
    active = null;
    await check('new', 'notebook');
    location.pathname = '/app/normal';
    await check('new');
    split = true;
    await check('exit');
});
