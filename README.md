# jeli-db (`@jeli/db`)

A client-side database for web apps. Tables live in the browser (IndexedDB, WebSQL/SQL or a flat-file store), are
queried through a transaction API or the `jQl` command language, and can sync with a FrontendOnly backend, including
live updates over a realtime socket.

```sh
npm install @jeli/db
```

Versions up to 1.x were published as `jelidb`; 3.0.0 onwards is `@jeli/db`.

## Quick start

```js
// memory, localStorage and sessionStorage are built in; register any other adapter first
jdb.storageAdapter.add('indexeddb', IndexedDBAdapter);   // dist/adapters/indexeddb

jdb('Shop', 1)
    .open({ storage: 'indexeddb', schemaPath: 'assets/schemas/' })
    .onCreate((event, next) => next())                  // first open
    .onUpgrade((event, next) => next())                 // version bump
    .then(event => {
        const db = event.result;

        // transaction API: write mode for insert/update/delete, read mode for select
        db.transaction('products', 'write')
            .insert([{ sku: 'A1', name: 'Lamp' }])
            .update([[{ sku: 'A1' }, { name: 'Desk lamp' }]])      // [where, changes] pairs
            .execute();

        db.transaction('products', 'read')
            .select('*', { where: { sku: 'A1' } })
            .execute()
            .then(res => console.log(res.getResult()));

        // jQl: select -[fields] -[table] -where(...) -limit(...) -orderBy(...)
        db.jQl('select -* -products').then(console.log, console.error);
    });
```

`open()` options include `storage`, `schemaPath`, `http` (the server client, see below), `live` (realtime),
`ignoreSync`, `isClientMode`, `isLoginRequired` and `useFrontendOnlySchema`. See
[`@types/index.d.ts`](@types/index.d.ts) for the full API.

## Files in the package

Every file is a UMD bundle: load it with a `<script>` tag (it sets the global in the table), `require()` or AMD.

| File | Global | Contents |
|---|---|---|
| `dist/jdb.js`, `dist/jdb.min.js` | `jdb` | The database, no HTTP code (the package's `main` is the minified one) |
| `dist/http.js` | `FoHttp` | The FrontendOnly API client: routes, auth headers, interceptors, XHR |
| `dist/adapters/indexeddb/index.js` | `IndexedDBAdapter` | IndexedDB storage |
| `dist/adapters/sql/index.js` | `sqlAdapter` | WebSQL/SQL storage |
| `dist/adapters/flat-file/index.js` | `FlatFileAdapter` | Flat-file storage |
| `dist/connectors/sync.js` | `DatabaseSyncConnector` | Push/pull sync with a FrontendOnly backend |
| `dist/connectors/realtime.js` | `RealTimeConnector` | Realtime socket channels and presence |
| `dist/connectors/scheduler.js` | `SchedulerConnector` | Scheduled sync |
| `dist/services/users.js`, `dist/services/sessions.js` | `UserService`, `SessionService` | User and session services |
| `@types/index.d.ts` | | TypeScript definitions |

Storage adapters other than memory, localStorage and sessionStorage ship here: register one with
`jdb.storageAdapter.add(name, Adapter)` before `open()`.

## Server client (FoHttp)

HTTP lives in `dist/http.js`. The platform routes and the request/response interceptors are global on `FoHttp`;
the server settings go on a client, which is passed to `open({ http })`. A database opened without one is
offline only, and its server calls reject with `code: 'NO_HTTP_CLIENT'`.

```js
import * as jdb from '@jeli/db/dist/jdb';
import * as FoHttp from '@jeli/db/dist/http';

FoHttp.API.set(apiList);                          // platform routes, shared by every client
FoHttp.interceptors.add('request', options => options);

const http = FoHttp.client({
    serviceHost: 'https://api.frontendonly.com',
    organisation: 'my-org',                       // defaults to "_"
    auth: { appKey, token: (org, app) => tokens.get(org, app) },
    interceptor: (options, route) => {},          // optional, this client only
    ajax: null                                    // optional, replaces the internal XHR (skips the global interceptors)
});
jdb('my-app', 1).open({ http, storage: 'localStorage' });
```

`appName` defaults to the database name. Each client keeps its own custom routes, loaded from `GET /functions`
on open unless `loadFunctions: false`; lookups check those and then `FoHttp.API`. The same client works without
a database:

```js
const api = FoHttp.client({ appName, organisation, serviceHost, auth: { appKey, token } });
await api.loadRoutes();
const me = await api.request('/user/me');
```

A client has `build(req)`, `send(options)`, `request(req)`, `loadRoutes()`, `routes` and `serviceHost`; any object
with those can be passed as `http`.

## Source layout (this repo)

| Path | Contents |
|---|---|
| `src/core` | Database, tables, transactions, query builder, schema handling, import/export |
| `src/http` | `FoHttp` (`dist/http.js`): clients, auth headers, route tables, interceptors, XHR |
| `src/plugins` | `jQl` commands: `create`, `alter`, `select`, `insert`, `update`, `delete`, `drop`, `truncate`, `batch`, `schema`, env commands |
| `src/connectors` | `realtime` (socket channels, presence), `sync` (push/pull with the server), `schedulers` |
| `src/services` | `users` and `sessions` |
| `packages/*` | Storage adapters (`indexeddb-adapter`, `sql-adapter`, `flat-file-adapter`), built to `dist/adapters/` |
| `@types` | TypeScript definitions |

## Server schema changes

With a FrontendOnly backend, a table whose server schema is newer (its `lastModified` moved on) is reloaded on the
next schema check. That happens when `alwaysCheckSchema` is set and the schema sync interval has passed. For
databases using `useFrontendOnlySchema`, a query that fails on an unknown column reloads that table's schema and
retries once.

## Development (this repo)

```sh
npm install
npm test             # mocha, test/**/*.spec.js
npm run build        # rebuild dist/ (scripts/build.js)
npm run test:types   # compile test/types/usage.ts against the declarations (after build)
```

Typings: `@types/index.d.ts` covers `jdb`; each bundle's declaration lives in `@types/dist/` and is copied next to the
bundle by the build, so deep imports such as `@jeli/db/dist/adapters/indexeddb/index.js` are typed.

Apps consume the bundled `dist/`, not `src/`, so rebuild after every change. Bundles and their source files are
listed in `scripts/build.js`; files are joined in alphabetical order within each pattern, so a class must sort
before the files that extend it.

## License

MIT
