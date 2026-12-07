const vm = require('vm');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const hasSqlite = (() => { try { execFileSync('sqlite3', ['-version']); return true; } catch (e) { return false; } })();

// stands in for cordova's sqlitePlugin: each statement runs through the sqlite3 CLI against a temp file
function fakeSqlitePlugin(dir) {
    let pending = 0;
    const literal = v => v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : "'" + String(v).replace(/'/g, "''") + "'";
    const bind = (sql, args) => { let i = 0; return sql.replace(/\?/g, () => literal(args[i++])); };
    function run(file, sql) {
        const out = execFileSync('sqlite3', ['-json', file, sql], { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 }).toString().trim();
        const rows = out ? JSON.parse(out) : [];
        return { rows: { length: rows.length, item: i => rows[i] } };
    }
    return {
        // first check after a tick: the facade's queue starts its next transaction in a microtask
        idle: () => new Promise(resolve => { const check = () => pending ? setTimeout(check, 2) : resolve(); setTimeout(check, 2); }),
        openDatabase(options) {
            const file = path.join(dir, options.name);
            return {
                transaction(callback, onError, onSuccess) {
                    pending++;
                    setTimeout(() => {
                        const queue = [];
                        const tx = { executeSql: (sql, args, ok, fail) => queue.push([sql, args || [], ok, fail]) };
                        try {
                            callback(tx);
                            while (queue.length) {
                                const [sql, args, ok, fail] = queue.shift();
                                let res;
                                try { res = run(file, bind(sql, args)); } catch (e) {
                                    if (!fail || fail(tx, { message: String(e.stderr || e.message) }) !== false) throw e;
                                    continue;
                                }
                                ok && ok(tx, res);
                            }
                            onSuccess && onSuccess();
                        } catch (e) {
                            onError && onError(e);
                        } finally {
                            pending--;
                        }
                    });
                }
            };
        }
    };
}

// the adapter's source files run in a sandbox whose window.sqlitePlugin is the fake
function loadAdapter(plugin, sandboxConsole) {
    const sandbox = { console: sandboxConsole || console, setTimeout, window: { sqlitePlugin: plugin } };
    vm.createContext(sandbox);
    const source = ['packages/sql-adapter/src/utils.js', 'packages/sql-adapter/src/sql.facade.js', 'packages/sql-adapter/index.js']
        .map(file => fs.readFileSync(path.join(ROOT, file), 'utf8'));
    vm.runInContext(source.concat(['globalThis.SqlAdapter = SqlAdapter;']).join('\n;\n'), sandbox);
    return sandbox;
}

const storageUtils = {
    storeMapping: { resourceName: '_r_', pendingSync: '_l_', nextSchemaSyncDate: '_nsd_' },
    generateStruct: cache => ({ version: cache.get('version'), tables: {} })
};

module.exports = { hasSqlite, fakeSqlitePlugin, loadAdapter, storageUtils };
