// Compile-only check of the published declarations (npm run test:types); follows the README.
import jdb = require('@jeli/db');
import IndexedDBAdapter = require('@jeli/db/dist/adapters/indexeddb/index.js');
import FlatFileAdapter = require('@jeli/db/dist/adapters/flat-file/index.js');
import DatabaseSyncConnector = require('@jeli/db/dist/connectors/sync.js');
import RealtimeConnector = require('@jeli/db/dist/connectors/realtime.js');
import Scheduler = require('@jeli/db/dist/connectors/scheduler.js');
import UserService = require('@jeli/db/dist/services/users.js');
import SessionService = require('@jeli/db/dist/services/sessions.js');
import FoHttp = require('@jeli/db/dist/http.js');

jdb.storageAdapter.add('indexeddb', IndexedDBAdapter).add(['flatfile'], FlatFileAdapter, true);
jdb.connectors.register('sync-connector', DatabaseSyncConnector);
jdb.connectors.register('realtime-connector', RealtimeConnector);
FoHttp.interceptors.add('request', options => options);
FoHttp.API.set({ URL: '/products', METHOD: 'GET' });

jdb('Shop', 1)
    .open({
        storage: 'indexeddb',
        schemaPath: 'assets/schemas/',
        http: FoHttp.client({ serviceHost: 'https://api.example.com', auth: { appKey: 'key', token: (org, app) => org + app } }),
        useFrontendOnlySchema: { loadData: ['products'], ttl: '1d' },
        ignoreSync: ['logs'],
        openOnNetworkError: true,
        loadFunctions: false
    })
    .onCreate((event, next) => next())
    .onUpgrade((event, next) => next())
    .then(async event => {
        event.warnings.forEach(w => console.warn(w.kind, w.message));
        const db = event.result as jdb.Database;

        const write = await db.transaction('products', 'write')
            .insert([{ sku: 'A1', name: 'Lamp' }])
            .update([[{ sku: 'A1' }, { name: 'Desk lamp' }]])
            .delete({ sku: 'B2' })
            .execute();

        const res = await db.transaction(['products as p', 'orders as o'], 'read')
            .select('p.sku, o.total', { where: { 'p.sku': 'A1' }, limit: 5 })
            .join({ table: 'o', on: 'p.sku=o.sku', type: 'left' })
            .orderBy('p.sku')
            .execute();
        const rows: any[] = res.getResult();
        res.openCursor(cursor => cursor.hasNext() && cursor.continue());

        await db.jQl('select -* -products');
        const info: jdb.TableInfo[] = db.info();
        const usage: string = db.env.usage();
        const created = db.createTbl('notes', { id: { type: 'INT', AUTO_INCREMENT: true } });
        created.result?.alter.add.column('title', { type: 'VARCHAR' });
        await db.api('/products');
        await db.storeProc().create('all', 'select -* -products').execute('all');
        await db.syncAll();
        db.discardPending('products', ['ref1']).discardLocalTables(['imported']);
        db.import('products').fromText('[]', 'json');
        db.onUpdate({ tableName: 'products' }).start();

        const users = new UserService((path, data) => db.api(path, data));
        const auth = await users.authorize({ email: 'a@example.com', password: 'x' });
        auth.getUserId();
        new SessionService(db.api.bind(db)).createSession({ name: 'cart' }).check();
        new Scheduler('Shop').checkScheduler();
        new DatabaseSyncConnector({ name: 'Shop', version: 1 }).Entity(['products']).configSync({}).processEntity();
        return { write, rows, info, usage };
    })
    .onError((err: unknown) => console.error(err));

jdb('Shop').requiresLogin().open().then(event => event.result.api({ path: '/user/login', method: 'POST' }));

const api = FoHttp.client({ appName: 'app', serviceHost: 'https://api.example.com', auth: { appKey: 'k' } });
api.request({ path: '/user/me' }).then(res => res);
api.loadRoutes();
