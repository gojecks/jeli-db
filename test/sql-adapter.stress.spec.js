const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { hasSqlite, fakeSqlitePlugin, loadAdapter, storageUtils } = require('./helpers/fake-sqlite');

// a seeded random workload through the adapter the way core drives it, checked against a plain model after reopening
// SQL_STRESS_STEPS / SQL_STRESS_SEED change the size and replay a failure
const STEPS = Number(process.env.SQL_STRESS_STEPS || 500);
const SEED = Number(process.env.SQL_STRESS_SEED || 20261115);

function random(seed) {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6D2B79F5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const SCHEMAS = {
    users: ['name', 'zip', 'age', 'active', 'meta'],
    posts: ['title', 'body'],
    likes: []
};

(hasSqlite ? describe : describe.skip)('sql adapter under load', function () {
    this.timeout(600000);
    let dir, plugin, sandbox, logged;

    const open = () => new Promise(resolve => {
        const adapter = sandbox.SqlAdapter({ name: 'app', location: 'default', key: 'k' }, storageUtils, () => resolve(adapter));
    });

    // anything the adapter logs is a write that failed
    const recordingConsole = () => {
        let inGroup = false;
        return {
            group: () => { inGroup = true; },
            groupEnd: () => { inGroup = false; },
            log: (...args) => { if (inGroup) logged.push(JSON.stringify(args).slice(0, 300)); },
            error: (...args) => logged.push(JSON.stringify(args.map(String)).slice(0, 300))
        };
    };

    beforeEach(function () {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jdb-sql-stress-'));
        plugin = fakeSqlitePlugin(dir);
        logged = [];
        sandbox = loadAdapter(plugin, recordingConsole());
    });

    // SQL_STRESS_KEEP=1 leaves the database file for inspection
    afterEach(() => process.env.SQL_STRESS_KEEP ? console.log('      kept', path.join(dir, 'app.db')) : fs.rmSync(dir, { recursive: true, force: true }));

    it(`keeps every table identical to the model through ${STEPS} mixed operations (seed ${SEED})`, async function () {
        const rnd = random(SEED);
        const pick = list => list[Math.floor(rnd() * list.length)];
        const int = (min, max) => min + Math.floor(rnd() * (max - min + 1));
        // values core stores; extra (non-schema) fields are never null, the adapter only reloads those when set
        const values = [
            () => int(-1e6, 1e6), () => rnd() * 1000, () => '00' + int(0, 999), () => 'null', () => 'true', () => '',
            () => true, () => false, () => ({ tags: ['a', 'b'], n: { deep: int(0, 9) } }), () => [1, 'two', { three: 3 }],
            () => "it's \"quoted\"", () => 'Zoë 🎉 ' + int(0, 99), () => 'x'.repeat(int(200, 2000)), () => '?, ?; DROP TABLE users;--'
        ];
        const value = () => pick(values)();
        const schemaValue = () => rnd() < 0.15 ? null : value();
        const extras = ['_v', 'seen', 'note', 'score'];

        const model = {};
        const ids = {};
        let db = await open();
        const tables = {};
        Object.keys(SCHEMAS).forEach(tbl => {
            model[tbl] = new Map();
            ids[tbl] = 0;
            tables[tbl] = { TBL_NAME: tbl, DB_NAME: 'app', lastInsertId: 0, columns: [Object.fromEntries(SCHEMAS[tbl].map(c => [c, {}]))] };
        });
        db.broadcast('onResolveSchema', [1, tables]);
        db.setItem('_r_', { resourceManager: Object.fromEntries(Object.keys(SCHEMAS).map(tbl => [tbl, {}])) });

        const memory = tbl => db.getItem(`${tbl}:data`);
        const ops = { insert: 0, update: 0, delete: 0, addColumn: 0, renameColumn: 0, dropColumn: 0, truncate: 0, reopen: 0 };

        for (let step = 0; step < STEPS; step++) {
            const tbl = pick(Object.keys(SCHEMAS));
            const live = [...model[tbl].keys()];
            const roll = rnd();

            if (roll < 0.45 || !live.length) {
                const rows = Array.from({ length: int(1, 20) }, () => {
                    const row = { _id: `${tbl}-${++ids[tbl]}` };
                    SCHEMAS[tbl].forEach(c => { row[c] = schemaValue(); });
                    if (rnd() < 0.5) row[pick(extras)] = value();
                    return row;
                });
                rows.forEach(row => model[tbl].set(row._id, JSON.parse(JSON.stringify(row))));
                db.broadcast('insert', [tbl, rows, true]);
                ops.insert++;
            } else if (roll < 0.70) {
                // core changes the in-memory row and broadcasts only the changed fields
                const changed = [...new Set(Array.from({ length: int(1, 5) }, () => pick(live)))].map(id => {
                    const field = rnd() < 0.6 && SCHEMAS[tbl].length ? pick(SCHEMAS[tbl]) : pick(extras);
                    const next = SCHEMAS[tbl].includes(field) ? schemaValue() : value();
                    const row = memory(tbl).find(r => r._id === id);
                    row[field] = next;
                    model[tbl].get(id)[field] = JSON.parse(JSON.stringify(next));
                    return { _id: id, [field]: next };
                });
                db.broadcast('update', [tbl, changed]);
                ops.update++;
            } else if (roll < 0.88) {
                const gone = [...new Set(Array.from({ length: int(1, 5) }, () => pick(live)))];
                gone.forEach(id => model[tbl].delete(id));
                const rows = memory(tbl);
                for (let i = rows.length - 1; i >= 0; i--) if (gone.includes(rows[i]._id)) rows.splice(i, 1);
                db.broadcast('delete', [tbl, gone]);
                ops.delete++;
            } else if (roll < 0.93) {
                // a new extra column filled on every row
                const column = `col${step}`;
                const filler = value();
                memory(tbl).forEach(row => { row[column] = filler; });
                model[tbl].forEach(row => { row[column] = JSON.parse(JSON.stringify(filler)); });
                db.broadcast('onAlterTable', [tbl, column, 1]);
                extras.push(column);
                ops.addColumn++;
            } else if (roll < 0.96) {
                const from = pick(extras.filter(c => c !== '_v'));
                const to = `${from}_r${step}`;
                memory(tbl).forEach(row => { if (from in row) { row[to] = row[from]; delete row[from]; } });
                model[tbl].forEach(row => { if (from in row) { row[to] = row[from]; delete row[from]; } });
                db.broadcast('onAlterTable', [tbl, [from, to], 0]);
                ops.renameColumn++;
            } else if (roll < 0.985) {
                const column = pick(extras.filter(c => c !== '_v'));
                memory(tbl).forEach(row => { delete row[column]; });
                model[tbl].forEach(row => { delete row[column]; });
                db.broadcast('onAlterTable', [tbl, column, 0]);
                ops.dropColumn++;
            } else {
                model[tbl].clear();
                db.broadcast('onTruncateTable', [tbl]);
                ops.truncate++;
            }

            // SQL_STRESS_VERIFY_EACH=1 finds the first step whose result differs (slow)
            if (process.env.SQL_STRESS_VERIFY_EACH) {
                await plugin.idle();
                try {
                    assertMatches(await open(), model);
                } catch (e) {
                    e.message = `after step ${step} (${tbl}, last op counts ${JSON.stringify(ops)}): ` + e.message;
                    throw e;
                }
            }

            if (step === Math.floor(STEPS / 2)) {
                await plugin.idle();
                db = await open();
                ops.reopen++;
                assertMatches(db, model);
            }
        }

        await plugin.idle();
        try {
            assertMatches(await open(), model);
        } catch (e) {
            if (logged.length) e.message += '\nadapter logged:\n' + logged.slice(0, 10).join('\n');
            throw e;
        }
        assert.deepStrictEqual(logged, [], 'the adapter logged failed statements');
        console.log('      ops:', JSON.stringify(ops), 'rows:', JSON.stringify(Object.fromEntries(Object.keys(model).map(t => [t, model[t].size]))));
    });

    function assertMatches(db, model) {
        Object.keys(model).forEach(tbl => {
            const byId = list => [...list].sort((a, b) => a._id.localeCompare(b._id, 'en', { numeric: true }));
            const stored = byId(JSON.parse(JSON.stringify(db.getItem(`${tbl}:data`))));
            const expected = byId([...model[tbl].values()]);
            assert.strictEqual(stored.length, expected.length, `${tbl}: ${stored.length} rows stored, ${expected.length} expected`);
            stored.forEach((row, i) => assert.deepStrictEqual(row, expected[i], `${tbl} row ${expected[i]._id}`));
        });
    }
});
