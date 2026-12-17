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
    const send = action => new Promise(resolve => listener({ type: 'midnight-split', action }, sender, resolve));
    return { calls, sender, send, tabs };
}

test('current and new chats use the adjacent tab and preserve the account', async () => {
    const { calls, send, sender } = setup();
    assert.equal((await send('status')).split, false);
    await send('current');
    await send('new');
    assert.deepEqual({ ...calls[0] }, {
        url: sender.url, index: 3, windowId: 5, pinned: false, splitWithTabId: 10
    });
    assert.equal(calls[1].url, 'https://gemini.google.com/u/1/app');
    sender.url = 'https://gemini.google.com/app/abc';
    await send('new');
    assert.equal(calls[2].url, 'https://gemini.google.com/app');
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
    await send('current');
    sender.frameId = 0;
    sender.origin = 'https://example.org';
    await send('new');
    sender.origin = 'https://gemini.google.com';
    delete tabs.createSplit;
    assert.equal((await send('current')).supported, false);
    assert.equal(calls.length, 0);
});

test('concurrent requests are ignored and Chrome errors allow retry', async () => {
    const { calls, send, tabs } = setup();
    await Promise.all([send('new'), send('current')]);
    assert.equal(calls.length, 1);
    const create = tabs.create;
    tabs.create = async () => { throw Error(); };
    assert.ok((await send('current')).error);
    tabs.create = create;
    assert.ok((await send('current')).ok);
});
