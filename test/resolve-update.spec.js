const assert = require('assert');
const vm = require('vm');
const fs = require('fs');
const path = require('path');

// privateApi is a build-concatenated class; load it alone with the few globals resolveUpdate touches
const source = fs.readFileSync(path.join(__dirname, '../src/core/abstract-core-api.js'), 'utf8');

function load(tables) {
    const broadcasts = [];
    const sandbox = {
        QueryTaskPerformer: { extend: (deep, target, source) => Object.assign(target, source) },
        copy: value => JSON.parse(JSON.stringify(value)),
        constants: {},
        DB_EVENT_NAMES: {},
        Map, Set, Promise, Object, Array, JSON
    };
    vm.runInNewContext(source + '\nthis.privateApi = privateApi;', sandbox);
    const api = sandbox.privateApi;
    api.getTableData = (db, tbl) => tables[tbl].rows;
    api.getTable = (db, tbl) => ({ primaryKey: tables[tbl].primaryKey });
    api.storageFacade.broadcast = (db, type, args) => broadcasts.push([type, args[0]]);
    return { api, broadcasts };
}

describe('resolveUpdate', () => {
    it('applies an update without _ref/_id by the table primary key', async () => {
        const tables = { user_info: { primaryKey: 'uid', rows: [{ _ref: 'r1', uid: 'me', verification: { photo: false } }] } };
        const { api } = load(tables);
        const result = await api.resolveUpdate('app', 'user_info', { update: [{ uid: 'me', verification: { photo: true } }] });
        assert.strictEqual(tables.user_info.rows[0].verification.photo, true);
        assert.deepStrictEqual(result.update.refs, ['r1']);
    });

    it('insertReplace updates a row it can match and inserts the rest', async () => {
        const tables = { user_info: { primaryKey: 'uid', rows: [{ _id: 'p-ann', uid: 'ann', name: 'Old' }] } };
        const { api } = load(tables);
        await api.resolveUpdate('app', 'user_info', { insertReplace: [{ _id: 'p-ann', uid: 'ann', name: 'Ann' }, { _id: 'p-bob', uid: 'bob', name: 'Bob' }] });
        assert.deepStrictEqual(tables.user_info.rows.map(row => row.name), ['Ann', 'Bob']);
    });

    it('does not report a row it already holds as an insert, e.g. our own write coming back', async () => {
        const tables = { messages: { rows: [{ _id: 'm1', content: 'mine' }] } };
        const { api } = load(tables);
        const result = await api.resolveUpdate('app', 'messages', { insert: [{ _id: 'm1', content: 'mine' }, { _id: 'm2', content: 'theirs' }] });
        assert.deepStrictEqual(tables.messages.rows.map(row => row._id), ['m1', 'm2']);
        assert.deepStrictEqual(result.insert.refs, ['m2']);
    });

    it('retain drops local rows that are not listed and stores that as a delete', async () => {
        const tables = { user_info: { primaryKey: 'uid', rows: [{ _id: 'p-me', uid: 'me' }, { _id: 'p-gone', uid: 'gone' }] } };
        const { api, broadcasts } = load(tables);
        const result = await api.resolveUpdate('app', 'user_info', { insertReplace: [{ _id: 'p-new', uid: 'new' }], retain: ['p-me', 'p-new'] });
        assert.deepStrictEqual(tables.user_info.rows.map(row => row._id), ['p-me', 'p-new']);
        assert.deepStrictEqual(result.delete.refs, ['p-gone']);
        assert.ok(broadcasts.some(([type]) => type === 'delete'), 'the prune reaches storage as a delete');
    });
});
