const assert = require('assert');
const vm = require('vm');
const fs = require('fs');
const path = require('path');

// realtime.js is build-concatenated; run it alone with a stub core API
function load(tables) {
    const updates = [];
    const sandbox = { Map, Set, Promise, Object };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/connectors/realtime/realtime.js'), 'utf8') + '\nthis.RealtimeConnector = RealtimeConnector;', sandbox);
    const Connector = sandbox.RealtimeConnector;
    Connector.coreApi = {
        getDBTableNames: () => Object.keys(tables),
        getTable: (db, tbl) => tables[tbl] || null,
        getTableCheckSum: (db, tbl) => ({ current: tables[tbl]._hash, previous: tables[tbl]._previousHash }),
        updateDB: (db, tbl, fn) => {
            const def = {};
            fn(def);
            Object.assign(tables[tbl], def);
            updates.push(tbl);
        }
    };
    return { Connector, updates };
}

const payloadFor = (Connector, existing) => {
    const context = { dbName: 'app', ref: 'db', isExistingDBMode: existing, options: { payload: { id: 'realtime' } }, types: ['insert'] };
    return { data: Connector.generatePayload(context), context };
};

describe('realtime pull checksums', () => {
    it('starts a table this device never finished pulling with a full scan, even with a hash from the schema', () => {
        const { Connector } = load({ circles: { _hash: 'from-schema', _previousHash: 'p' } });
        const { data } = payloadFor(Connector, true);
        assert.deepStrictEqual(JSON.parse(JSON.stringify(data.payload.circles.checksum)), { current: null, previous: null });
    });

    it('continues from the table hash once the table was pulled completely', () => {
        const { Connector } = load({ circles: { _hash: 'h2', _previousHash: 'h1', _realtimeSynced: true } });
        const { data } = payloadFor(Connector, true);
        assert.strictEqual(data.payload.circles.checksum.current, 'h2');
    });

    it('marks the requested tables synced once, after a pull with nothing left to send', () => {
        const tables = { circles: { _hash: 'h' }, messages: { _hash: 'm', _realtimeSynced: true } };
        const { Connector, updates } = load(tables);
        const { context } = payloadFor(Connector, false);
        Connector.markSynced('app', context.requestedTables);
        assert.strictEqual(tables.circles._realtimeSynced, true);
        assert.deepStrictEqual(updates, ['circles'], 'an already-synced table is not rewritten');
    });
});
