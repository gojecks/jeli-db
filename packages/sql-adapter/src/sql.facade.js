/**
 * thin promise wrapper over sqlitePlugin / WebSQL
 * statements are [sql, args] pairs, transactions run in the order they are issued
 */
class CoreSqlFacade {
    static quote(name) {
        return '"' + String(name).replace(/"/g, '""') + '"';
    }

    // every value is stored as JSON so strings like "123" keep their type
    static encode(value) {
        return value === undefined ? null : JSON.stringify(value);
    }

    // rows are flat {_id, ...columns}; the SQLite key column is still named _ref
    static refOf(row) {
        return row._id;
    }

    static dataOf(row) {
        return Object.keys(row).reduce((accum, key) => {
            if (key !== '_id') accum[key] = row[key];
            return accum;
        }, {});
    }

    static createTableSql(table, keyColumn, columns) {
        var definitions = [CoreSqlFacade.quote(keyColumn) + ' UNIQUE']
            .concat(columns.filter(column => column !== keyColumn).map(CoreSqlFacade.quote));
        return ['CREATE TABLE IF NOT EXISTS ' + CoreSqlFacade.quote(table) + ' (' + definitions.join(',') + ')', []];
    }

    static addColumnSql(table, column) {
        return ['ALTER TABLE ' + CoreSqlFacade.quote(table) + ' ADD COLUMN ' + CoreSqlFacade.quote(column), []];
    }

    static insertSql(table, row) {
        var data = CoreSqlFacade.dataOf(row);
        var keys = ['_ref'].concat(Object.keys(data));
        var values = [CoreSqlFacade.refOf(row)].concat(Object.keys(data).map(key => CoreSqlFacade.encode(data[key])));
        return ['INSERT OR REPLACE INTO ' + CoreSqlFacade.quote(table) + ' (' + keys.map(CoreSqlFacade.quote).join(',') + ') VALUES (' + keys.map(() => '?').join(',') + ')', values];
    }

    static updateSql(table, ref, data) {
        var keys = Object.keys(data);
        if (!keys.length) return null;
        var values = keys.map(key => CoreSqlFacade.encode(data[key])).concat([ref]);
        return ['UPDATE ' + CoreSqlFacade.quote(table) + ' SET ' + keys.map(key => CoreSqlFacade.quote(key) + '=?').join(',') + ' WHERE "_ref"=?', values];
    }

    static dropTableSql(table) {
        return ['DROP TABLE IF EXISTS ' + CoreSqlFacade.quote(table), []];
    }

    static createInstance(options) {
        var openOptions = Object.assign({}, options, { name: options.name + '.db' });
        var sqlInstance = null;
        if (window.sqlitePlugin) {
            sqlInstance = window.sqlitePlugin.openDatabase(openOptions);
        } else if (window.openDatabase) {
            sqlInstance = window.openDatabase(openOptions.name, '', openOptions.name + ' Storage for webSql', 50 * 1024 * 1024);
        }

        return new CoreSqlFacade(sqlInstance);
    }

    constructor(sqlInstance) {
        if (!sqlInstance)
            throw new TypeError('No Supported interface found for SqlAdapter');

        this.sqlInstance = sqlInstance;
        // table -> Set of its real columns; only read and changed inside queued tasks
        this.columns = new Map();
        this.tail = Promise.resolve();
    }

    // every operation runs after the previous one finished, so SQLite sees them in the order they were issued
    enqueue(task) {
        var run = this.tail.then(task);
        this.tail = run.then(noop, noop);
        return run;
    }

    /**
     * a failed statement is collected in errors and the rest of the transaction still commits
     * @param {*} statements
     */
    transact(statements) {
        statements = statements.filter(Boolean);
        if (!statements.length) {
            return Promise.resolve({ results: [], errors: [] });
        }

        return new Promise((resolve, reject) => {
            var results = [], errors = [];
            this.sqlInstance.transaction(tx => {
                statements.forEach((statement, idx) => {
                    tx.executeSql(statement[0], statement[1] || [], (_, res) => {
                        results[idx] = res;
                    }, (_, err) => {
                        errors.push(err);
                        return false;
                    });
                });
            }, reject, () => resolve({ results: results, errors: errors }));
        });
    }

    execute(statements) {
        return this.enqueue(() => this.transact(statements));
    }

    // schema changes forget the cached columns when they run, not when they are issued
    alter(tables, statements) {
        return this.enqueue(() => {
            tables.forEach(table => this.columns.delete(table));
            return this.transact(statements);
        });
    }

    query(sql, args) {
        return this.execute([[sql, args || []]]).then(CoreSqlFacade.firstResult);
    }

    static firstResult(res) {
        return res.errors.length ? Promise.reject(res.errors[0]) : res.results[0];
    }

    createTable(table, keyColumn, columns) {
        return this.alter([table], [CoreSqlFacade.createTableSql(table, keyColumn, columns || [])]).then(CoreSqlFacade.firstResult);
    }

    // existing columns fail with "duplicate column" and are ignored
    addColumns(table, columns) {
        return this.alter([table], columns.map(column => CoreSqlFacade.addColumnSql(table, column)));
    }

    // the table's real columns, read once; rows can carry fields the schema doesn't list (the server's _v)
    knownColumns(table) {
        if (this.columns.has(table)) return Promise.resolve(this.columns.get(table));
        return this.transact([['PRAGMA table_info(' + CoreSqlFacade.quote(table) + ')', []]]).then(res => {
            var known = new Set();
            var info = res.results[0];
            for (var i = 0; info && i < info.rows.length; i++) known.add(info.rows.item(i).name);
            this.columns.set(table, known);
            return known;
        });
    }

    // adds the columns rows bring that the table lacks, in the same transaction as the write;
    // statements are built now, core keeps changing the same row objects (e.g. a column rename)
    write(table, rows, statements) {
        var fields = new Set();
        rows.forEach(row => Object.keys(CoreSqlFacade.dataOf(row)).forEach(key => fields.add(key)));
        return this.enqueue(() => this.knownColumns(table).then(known => {
            var added = [];
            fields.forEach(key => {
                if (!known.has(key)) {
                    known.add(key);
                    added.push(CoreSqlFacade.addColumnSql(table, key));
                }
            });
            return this.transact(added.concat(statements));
        }));
    }

    insert(table, rows) {
        return this.write(table, rows, rows.map(row => CoreSqlFacade.insertSql(table, row)));
    }

    update(table, rows) {
        return this.write(table, rows, rows.map(row => CoreSqlFacade.updateSql(table, CoreSqlFacade.refOf(row), CoreSqlFacade.dataOf(row))));
    }

    delete(table, refs) {
        var sql = 'DELETE FROM ' + CoreSqlFacade.quote(table) + ' WHERE "_ref"=?';
        return this.execute(refs.map(ref => [sql, [typeof ref === 'object' ? CoreSqlFacade.refOf(ref) : ref]]));
    }

    truncate(table) {
        return this.query('DELETE FROM ' + CoreSqlFacade.quote(table));
    }

    select(table, limit, offset) {
        return this.query('SELECT * FROM ' + CoreSqlFacade.quote(table) + ' ORDER BY rowid LIMIT ? OFFSET ?', [limit, offset]);
    }

    renameTable(oldName, newName) {
        return this.alter([oldName, newName], [['ALTER TABLE ' + CoreSqlFacade.quote(oldName) + ' RENAME TO ' + CoreSqlFacade.quote(newName), []]])
            .then(CoreSqlFacade.firstResult);
    }

    // RENAME COLUMN needs SQLite 3.25+, otherwise add the new column and copy the values across
    renameColumn(table, oldName, newName) {
        var tbl = CoreSqlFacade.quote(table);
        return this.alter([table], [
            ['ALTER TABLE ' + tbl + ' RENAME COLUMN ' + CoreSqlFacade.quote(oldName) + ' TO ' + CoreSqlFacade.quote(newName), []],
            CoreSqlFacade.addColumnSql(table, newName),
            // qualified, so a missing column errors instead of becoming a string literal
            ['UPDATE ' + tbl + ' SET ' + CoreSqlFacade.quote(newName) + '=' + tbl + '.' + CoreSqlFacade.quote(oldName), []]
        ]);
    }

    // DROP COLUMN needs SQLite 3.35+, otherwise the column is emptied
    dropColumn(table, column) {
        var tbl = CoreSqlFacade.quote(table);
        return this.alter([table], [
            ['ALTER TABLE ' + tbl + ' DROP COLUMN ' + CoreSqlFacade.quote(column), []],
            ['UPDATE ' + tbl + ' SET ' + CoreSqlFacade.quote(column) + '=NULL', []]
        ]);
    }

    dropTables(tables) {
        return this.alter(tables, tables.map(CoreSqlFacade.dropTableSql));
    }
}
