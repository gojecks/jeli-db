const assert = require('assert');
const vm = require('vm');
const fs = require('fs');
const path = require('path');

const read = file => fs.readFileSync(path.join(__dirname, '../src', file), 'utf8');
const source = ['core/abstract-container.js', 'core/abstract-core-api.js', 'storage/default.js'].map(read).join('\n;\n');

function fakeLocalStorage(initial) {
    const store = Object.assign({}, initial);
    const api = {
        getItem: key => (key in store ? store[key] : null),
        setItem: (key, value) => { store[key] = String(value); },
        removeItem: key => { delete store[key]; },
        clear: () => Object.keys(store).forEach(key => delete store[key])
    };
    const proxy = new Proxy(store, {
        get: (target, key) => (key in api ? api[key] : target[key]),
        set: (target, key, value) => { target[key] = String(value); return true; }
    });
    return { store, proxy };
}

function load(initial) {
    const { store, proxy } = fakeLocalStorage(initial);
    const adapters = new Map();
    class Stub { }
    const sandbox = {
        constants: { DATATYPES: 'dt', RESOLVERS: 'rs', RESOURCEMANAGER: 'rm', RECORDRESOLVERS: 'rr', STORAGE: 'st' },
        DataTypeHandler: Stub, openedDBResolvers: Stub, CoreDataResolver: Stub,
        ResourceManager: class { removeResource() { } },
        Database: { storageAdapter: { add: (names, fn) => names.forEach(name => adapters.set(name, fn)), get: name => adapters.get(name) } },
        isfunction: fn => typeof fn === 'function',
        isequal: (a, b) => a === b,
        GUID: () => 'guid',
        errorBuilder: msg => { throw new Error(msg); },
        DB_EVENT_NAMES: {}, QueryTaskPerformer: { extend: () => ({}) },
        localStorage: proxy,
        document: { addEventListener() { } },
        Map, Set, Promise, Object, Array, JSON, setTimeout
    };
    sandbox.self = sandbox;
    sandbox.window = { addEventListener() { } };
    vm.runInNewContext(source + '\nthis.privateApi = privateApi;', sandbox);
    return { api: sandbox.privateApi, store };
}

const openStorage = (api, name, config) => new Promise(resolve => {
    api.setActiveDB(name).setStorage(name, Object.assign({ storage: 'localStorage' }, config), resolve);
});

describe('storage per environment', () => {
    it('reopens a closed DB with fresh resolvers so the new config is registered', async () => {
        const { api } = load();
        await openStorage(api, 'app', {});
        const container = api.getActiveDB('app');
        assert.strictEqual(container.open(), false);
        container.incrementInstance();
        const firstResolvers = container.get('rs');

        await api.closeDB('app', false);
        assert.strictEqual(container.instance, 0);
        assert.strictEqual(container.open(), false, 'a reopen is treated as a first open');
        assert.notStrictEqual(container.get('rs'), firstResolvers);
    });

    it('keeps each storageName under its own keys', async () => {
        const { api, store } = load();
        await openStorage(api, 'app', {});
        api.getStorage('app').setItem('version', 1);
        await openStorage(api, 'app', { storageName: 'app@stage' });
        api.getStorage('app').setItem('version', 2);

        assert.strictEqual(store['app:version'], '1');
        assert.strictEqual(store['app@stage:version'], '2');
    });

    it('drop removes only the DB keys, not the rest of localStorage', async () => {
        const { api, store } = load({ 'auth:token': 'keep', 'other:version': '1' });
        await openStorage(api, 'app', { storageName: 'app@stage' });
        api.getStorage('app').setItem('version', 2);

        await new Promise(resolve => api.storageFacade.drop('app', resolve));
        assert.deepStrictEqual(Object.keys(store).sort(), ['auth:token', 'other:version']);
    });
});
