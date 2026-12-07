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

describe('batchTransaction', () => {
    let db;
    const rows = async table => (await db.transaction(table, 'read').select('*').execute()).getResult().map(r => r.name);

    before(async function () {
        this.timeout(20000);
        const jdb = loadJdb();
        db = (await jdb('batch-spec', 1).open({ storage: 'memory' })).result;
        const columns = { id: { type: 'INT', AUTO_INCREMENT: true, PRIMARY_KEY: true }, name: { type: 'VARCHAR' } };
        db.createTbl('a', columns);
        db.createTbl('b', columns);
    });

    it('updates rows of the table named in each update, not the first table', async () => {
        const res = await db.batchTransaction([
            { type: 'insert', table: 'a', data: [{ name: 'a1' }] },
            { type: 'insert', table: 'b', data: [{ name: 'b1' }] },
            { type: 'update', table: 'b', query: { name: 'b1' }, data: { name: 'b2' } }
        ]);
        assert.strictEqual(res.message, 'Batch transaction complete');
        assert.strictEqual(res.transactions[2].table, 'b');
        assert.strictEqual(res.transactions[2].totalUpdated, 1);
        assert.deepStrictEqual(await rows('a'), ['a1']);
        assert.deepStrictEqual(await rows('b'), ['b2']);
    });

    it('resolves without syncing when live is off', async () => {
        const res = await db.batchTransaction([{ type: 'delete', table: 'a', query: { name: 'a1' } }]);
        assert.strictEqual(res.sync, undefined);
        assert.deepStrictEqual(await rows('a'), []);
    });
});
