const assert = require('assert');
const vm = require('vm');
const fs = require('fs');
const path = require('path');

const source = fs.readFileSync(path.join(__dirname, '../src/core/application/resolvers/data.js'), 'utf8');

// a table at `hash`; isResolved's write lands in table
function load(hash) {
    const table = { _hash: hash, _previousHash: 'older' };
    const sandbox = {
        privateApi: {
            storageFacade: { get: () => null, set: () => {} },
            storeMapping: { pendingSync: '_l_' },
            updateDB: (db, tbl, fn) => {
                const ret = { _hash: table._hash, _previousHash: table._previousHash };
                fn(ret);
                Object.assign(table, ret);
            }
        },
        isemptyobject: obj => !Object.keys(obj).length
    };
    vm.runInNewContext(source + '\nthis.CoreDataResolver = CoreDataResolver;', sandbox);
    return { resolver: new sandbox.CoreDataResolver('app'), table };
}

describe('CoreDataResolver#isResolved checksum', () => {
    it('moves to the write\'s hash when the table was at the hash just before it', () => {
        const { resolver, table } = load('h1');
        resolver.isResolved('messages', 'h2', 'h1');
        assert.strictEqual(`${table._hash}:${table._previousHash}`, 'h2:h1');
    });

    it('keeps its hash when someone else wrote in between, so the next pull still fetches their rows', () => {
        const { resolver, table } = load('h1');
        resolver.isResolved('messages', 'h3', 'h2');
        assert.strictEqual(`${table._hash}:${table._previousHash}`, 'h1:older');
    });

    it('keeps its hash when the response does not say what came before', () => {
        const { resolver, table } = load('h1');
        resolver.isResolved('messages', 'h2');
        assert.strictEqual(table._hash, 'h1');
    });
});
