const assert = require('assert');
const vm = require('vm');
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', 'src/connectors/sync/deleteState.js'), 'utf8');

function harness(response) {
    const sandbox = { console, Promise };
    vm.createContext(sandbox);
    vm.runInContext(`
globalThis.__log = { messages: [], started: [], reset: 0, store: { app: { table: { t1: 'h', t2: 'h' }, database: {}, rename: {} } } };
var syncHelper = {
    setMessage: m => __log.messages.push(m),
    request: (app, api, ref, data) => Promise.resolve(__response),
    finalizeProcess: () => {}
};
var startSyncState = (app, resource, db) => __log.started.push({ app, resource, db });
var __db = { get: () => ({ deleteManager: () => ({ reset: () => { __log.reset++; } }) }) };
var DatabaseSyncConnector = { coreApi: {
    storeMapping: { delRecordName: '_d_' },
    constants: { RESOLVERS: 'r' },
    storageFacade: { get: () => __log.store, set: (k, v) => { __log.store = v; } },
    getActiveDB: () => __db
} };
${src}
globalThis.DeleteSyncState = DeleteSyncState;`, sandbox);
    sandbox.__response = response;
    return sandbox;
}

const flush = () => new Promise(r => setTimeout(r, 0));

describe('DeleteSyncState', () => {
    it('dropping tables cleans up and continues the sync without a page error', async () => {
        const s = harness({ removed: { t1: true, t2: true } });
        const resource = { resourceManager: {} };
        s.DeleteSyncState.mainProcess('app', { table: { t1: 'h', t2: 'h' }, database: {}, rename: {} }, resource);
        await flush();
        assert.deepStrictEqual(Object.keys(s.__log.store.app.table), []);
        assert.strictEqual(s.__log.reset, 1);
        assert.strictEqual(s.__log.started.length, 1);
        assert.strictEqual(s.__log.started[0].resource, resource);
        assert.ok(s.__log.started[0].db, 'passes the active DB, not a boolean');
    });

    it('a table the server refused stays queued and reports its message', async () => {
        const s = harness({ removed: { t1: true, t2: false } });
        s.DeleteSyncState.mainProcess('app', { table: { t1: 'h', t2: 'h' }, database: {}, rename: {} }, {});
        await flush();
        assert.deepStrictEqual(Object.keys(s.__log.store.app.table), ['t2']);
        assert.strictEqual(s.__log.reset, 0);
        assert.ok(s.__log.messages.includes('Unable to remove table (t2) from the server'));
    });
});
