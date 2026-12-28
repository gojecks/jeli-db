const assert = require('assert');
const vm = require('vm');
const fs = require('fs');
const path = require('path');

const src = file => fs.readFileSync(path.join(__dirname, '../src', file), 'utf8');

// the http.js bundle's sources, run alone the way the build joins them
function loadFoHttp(globals) {
    const files = ['utils/common.js', 'utils/serializer.js', 'utils/b64.js', 'core/helpers/promise.core.js', 'http/ajax.js', 'http/cookie-manager.js', 'http/fo-http.js', 'http/routes.js'];
    const sandbox = Object.assign({ btoa, atob, console, Promise, setTimeout, clearTimeout }, globals);
    vm.runInNewContext(files.map(src).join('\n\n') + '\nthis.FoHttp = FoHttp;', sandbox);
    return sandbox.FoHttp;
}

const token = exp => 'h.' + Buffer.from(JSON.stringify({ exp })).toString('base64') + '.s';

describe('FoHttp transport', () => {
    let FoHttp, sent;
    beforeEach(() => {
        FoHttp = loadFoHttp();
        FoHttp.API.set([{ URL: '/user/me', METHOD: 'GET', AUTH_TYPE: 1 }, { URL: '/functions', METHOD: 'GET', AUTH_TYPE: 0 }]);
        sent = [];
    });

    const client = extra => FoHttp.client(Object.assign({
        appName: 'app', organisation: 'org', serviceHost: 'https://api.example.com',
        auth: { appKey: 'KEY', token: () => ({ bearer: token(Math.floor(Date.now() / 1000) + 600) }) },
        ajax: options => { sent.push(options); return Promise.resolve({ ok: options.url }); }
    }, extra));

    it('builds the request from the context: host, method and bearer for AUTH_TYPE 1', async () => {
        const res = await client().request('/user/me');
        assert.deepStrictEqual(res, { ok: 'https://api.example.com/user/me' });
        assert.strictEqual(sent[0].type, 'get');
        assert.ok(sent[0].headers.Authorization.startsWith('Bearer h.'));
        assert.strictEqual(Buffer.from(sent[0].headers['X-REQ-OPTS'], 'base64').toString().split(':').slice(0, 2).join(':'), 'org:app');
    });

    it('sends the app key for an AUTH_TYPE 0 route and runs the context interceptor', async () => {
        const seen = [];
        await client({ interceptor: (options, route) => seen.push(route.URL) }).request({ path: '/functions' });
        assert.strictEqual(sent[0].headers.Authorization, 'Basic KEY');
        assert.deepStrictEqual(seen, ['/functions']);
    });

    it('rejects a route that is not mapped without sending', async () => {
        const err = await client().request({ path: '/nope', method: 'post' }).then(() => null, e => e);
        assert.strictEqual(err.code, 'API_NOT_MAPPED');
        assert.strictEqual(err.route, 'POST /nope');
        assert.strictEqual(sent.length, 0);
    });

    it('loads the app routes from /functions, then requests them', async () => {
        const app = FoHttp.client({
            appName: 'app', serviceHost: 'https://h', auth: { appKey: 'K' },
            ajax: options => { sent.push(options.url); return Promise.resolve(options.url.endsWith('/functions') ? [{ URL: '/mine', METHOD: 'POST', AUTH_TYPE: 0 }] : 'done'); }
        });
        await app.loadRoutes();
        assert.strictEqual(await app.request({ path: '/mine', method: 'post' }), 'done');
        assert.deepStrictEqual(sent, ['https://h/functions', 'https://h/mine']);
    });

    it('built options carry their client, hidden from serialisation', async () => {
        const app = FoHttp.client({ serviceHost: 'https://h', auth: { appKey: 'K' }, ajax: options => { sent.push(options.url); return Promise.resolve('ok'); } });
        const options = app.build({ path: '/functions' });
        assert.strictEqual(options.$client, app);
        assert.ok(!Object.keys(options).includes('$client'));
        assert.strictEqual(await options.$client.send(options), 'ok');
        assert.deepStrictEqual(sent, ['https://h/functions']);
    });

    it('a client defaults organisation to _ and keeps its own route table', () => {
        const a = FoHttp.client({ appName: 'a' });
        const b = FoHttp.client({ appName: 'b' });
        assert.strictEqual(a.organisation, '_');
        assert.notStrictEqual(a.routes, b.routes);
    });

    it('runs FoHttp.interceptors on requests sent through the internal XHR', () => {
        const seen = [];
        FoHttp.interceptors.add('request', options => { seen.push(options.url); return options; });
        const options = FoHttp.client({ serviceHost: 'https://h', auth: { appKey: 'K' } }).build({ path: '/functions' });
        options.xhr = { open() { }, setRequestHeader() { }, send() { }, addEventListener() { }, upload: { addEventListener() { } } };
        options.$client.send(options).then(null, () => null);
        assert.deepStrictEqual(seen, ['https://h/functions']);
    });

    it('marks FormData bodies so they are sent as is', () => {
        const FormData = class { };
        const Http = loadFoHttp({ FormData });
        Http.API.set([{ URL: '/upload', METHOD: 'POST' }]);
        const options = Http.build({ appName: 'a', auth: { appKey: 'K' } }, { path: '/upload', method: 'post', data: new FormData() });
        assert.strictEqual(options.processData, false);
        assert.strictEqual(options.contentType, false);
    });
});
