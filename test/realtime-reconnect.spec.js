const assert = require('assert');
const vm = require('vm');
const fs = require('fs');
const path = require('path');

const src = file => fs.readFileSync(path.join(__dirname, '../src', file), 'utf8');

// http/ajax.js is build-concatenated; run it alone with stub helpers
function loadXhr() {
    const sandbox = {
        Map, Promise, Object, JSON, Array,
        HttpInterceptors: { run: (type, options) => options },
        noop: () => {},
        isundefined: v => v === undefined,
        isobject: v => v !== null && typeof v === 'object',
        isfunction: v => typeof v === 'function',
        isstring: v => typeof v === 'string',
        inarray: (v, list) => list.includes(v),
        $cookie: () => null,
        DBPromiseExtension: class { constructor() { this.handlers = {}; } call() {} },
        DBPromise: class extends Promise { constructor(fn) { super(fn); } }
    };
    vm.runInNewContext(src('http/ajax.js') + '\nthis.AjaxSetup = AjaxSetup;', sandbox);
    return sandbox.AjaxSetup;
}

// a Capacitor-patched XHR after a failed native request: headers are undefined
function failedNativeXhr() {
    const listeners = {};
    return {
        readyState: 0, status: 0, responseText: '', mimeType: null, _headers: undefined,
        addEventListener: (type, fn) => { listeners[type] = fn; },
        open() {}, setRequestHeader() {},
        getResponseHeader(name) { return this._headers[name]; },
        send() { this.readyState = 4; setTimeout(() => listeners.loadend && listeners.loadend(), 0); }
    };
}

function loadSocket() {
    const sockets = [];
    class FakeWebSocket {
        constructor(url) { this.url = url; this.readyState = 0; this.listeners = {}; this.OPEN = 1; sockets.push(this); }
        addEventListener(type, fn) { this.listeners[type] = fn; }
        removeEventListener(type) { delete this.listeners[type]; }
        fire(type, data) { const fn = this.listeners[type]; fn && fn(Object.assign({ type }, data)); }
        close() { if (this.readyState < 2) { this.readyState = 3; this.fire('close'); } }
        send() {}
    }
    const sandbox = { WebSocket: FakeWebSocket, JSON, Array, Object, setTimeout, clearTimeout, console: { log() {} } };
    vm.runInNewContext(src('connectors/realtime/realtime.socket.event.js') + '\n' + src('connectors/realtime/socket.js') + '\nthis.SocketService = SocketService; this.RealtimeSocketEvent = RealtimeSocketEvent;', sandbox);
    const parentEvents = new sandbox.RealtimeSocketEvent();
    const emitted = [];
    const origEmit = parentEvents.emit.bind(parentEvents);
    parentEvents.emit = (name, args) => { emitted.push(name); return origEmit(name, args); };
    const parent = { events: parentEvents, options: { socketPingTime: 60000, socketSubProtocols: ['json'] } };
    const service = new sandbox.SocketService(parent);
    return { service, parent, sockets, emitted };
}

describe('realtime reconnect', () => {
    it('settles a request whose failed native response has no headers', async () => {
        const AjaxSetup = loadXhr();
        const outcome = await AjaxSetup.request({ url: 'http://x/database/updates', type: 'post', xhr: failedNativeXhr() })
            .then(() => 'resolved', err => err);
        assert.notStrictEqual(outcome, 'resolved');
        assert.strictEqual(outcome.status, 0);
    });

    it('reports a socket that errors on connect as disconnected, so it is requested again', () => {
        const { service, parent, sockets, emitted } = loadSocket();
        parent.events.emit('socket.connect', ['ws://h/connect/k']);
        sockets[0].fire('error');
        assert.ok(emitted.includes('socket.disconnected'));
        assert.strictEqual(service.destroyed, false);
        assert.strictEqual(service.socket, null);
    });

    it('opens a new socket after a dropped one and counts the retry', () => {
        const { service, parent, sockets, emitted } = loadSocket();
        parent.events.emit('socket.connect', ['ws://h/connect/k']);
        sockets[0].readyState = 1;
        sockets[0].fire('open');
        sockets[0].fire('error');
        assert.strictEqual(service.retryTime, 1);
        parent.events.emit('socket.connect', ['ws://h/connect/k2']);
        assert.strictEqual(sockets.length, 2);
        sockets[1].readyState = 1;
        sockets[1].fire('open');
        assert.strictEqual(emitted.filter(e => e === 'socket.connected').length, 2);
    });

    it('stays down after the app disconnects it', () => {
        const { service, parent, sockets, emitted } = loadSocket();
        parent.events.emit('socket.connect', ['ws://h/connect/k']);
        parent.events.emit('disconnected');
        assert.strictEqual(service.destroyed, true);
        assert.ok(!emitted.includes('socket.disconnected'));
    });
});
