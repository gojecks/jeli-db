const assert = require('assert');
const vm = require('vm');
const fs = require('fs');
const path = require('path');

const source = fs.readFileSync(path.join(__dirname, '../src/core/application/resolvers/data.js'), 'utf8');

// a resolver with pending writes; what it persists lands in saved
function load(pending) {
    const saved = [];
    const sandbox = {
        privateApi: {
            storageFacade: { get: () => JSON.parse(JSON.stringify(pending)), set: (key, value) => saved.push(JSON.parse(JSON.stringify(value))) },
            storeMapping: { pendingSync: '_l_' }
        },
        isemptyobject: obj => !Object.keys(obj).length
    };
    vm.runInNewContext(source + '\nthis.CoreDataResolver = CoreDataResolver;', sandbox);
    return { resolver: new sandbox.CoreDataResolver('app'), saved };
}

describe('CoreDataResolver#discard', () => {
    it('forgets the pending writes of the given rows and keeps the others', () => {
        const { resolver, saved } = load({ messages: { data: { insert: { m1: true, m2: true }, update: { m1: { a: 1 } }, delete: {} }, columns: {} } });
        resolver.discard('messages', ['m1']);
        const data = resolver.records.messages.data;
        assert.deepStrictEqual(Object.keys(data.insert), ['m2']);
        assert.deepStrictEqual(Object.keys(data.update), []);
        assert.deepStrictEqual(Object.keys(saved[0].messages.data.insert), ['m2'], 'the change is persisted');
    });

    it('does nothing for a table without pending writes', () => {
        const { resolver, saved } = load({});
        resolver.discard('messages', ['m1']);
        assert.strictEqual(saved.length, 0);
    });
});
