const assert = require('assert');
const path = require('path');
const { execFileSync } = require('child_process');

// runs the built bundle against memory storage, with the browser globals it expects
function loadJdb() {
    const root = path.join(__dirname, '..');
    execFileSync(process.execPath, [path.join(root, 'scripts/build.js')], { stdio: 'ignore' });
    const mem = {};
    const storage = { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } };
    for (const key of ['localStorage', 'sessionStorage']) Object.defineProperty(globalThis, key, { configurable: true, value: storage });
    Object.assign(globalThis, { self: globalThis, window: globalThis, document: { addEventListener() { } }, addEventListener() { } });
    const file = path.join(root, 'dist/jdb.js');
    delete require.cache[file];
    return require(file);
}

describe('insert with table indexes', () => {
    let db;
    const insert = async (table, data) => {
        try {
            return await db.transaction(table, 'write').insert(data).execute();
        } catch (e) {
            return e;
        }
    };
    const names = async table => (await db.transaction(table, 'read').select('*').execute()).getResult().map(r => r.name);

    before(async function () {
        this.timeout(20000);
        const jdb = loadJdb();
        db = (await jdb('insert-index-spec', 1).open({ storage: 'memory' })).result;
        const columns = { fid: { type: 'VARCHAR' }, sid: { type: 'VARCHAR' }, name: { type: 'VARCHAR' }, email: { type: 'VARCHAR' } };
        db.createTbl('pairs', columns, { index: { pair: { unique: true, fields: ['fid', 'sid'], unordered: true } } });
        db.createTbl('people', columns, { index: { email: { unique: true } } });
    });

    it('a composite unique index does not block different rows', async () => {
        await insert('pairs', [{ fid: 'a', sid: 'b', name: 'ab' }]);
        await insert('pairs', [{ fid: 'a', sid: 'c', name: 'ac' }]);
        assert.deepStrictEqual(await names('pairs'), ['ab', 'ac']);
    });

    it('rows without the indexed field are not duplicates of each other', async () => {
        await insert('people', [{ name: 'p1' }]);
        await insert('people', [{ name: 'p2' }]);
        assert.deepStrictEqual(await names('people'), ['p1', 'p2']);
    });

    it('a single-field unique index still skips a duplicate', async () => {
        await insert('people', [{ name: 'p3', email: 'x@y.test' }]);
        await insert('people', [{ name: 'p4', email: 'x@y.test' }]);
        assert.deepStrictEqual(await names('people'), ['p1', 'p2', 'p3']);
    });
});
