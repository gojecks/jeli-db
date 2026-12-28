/**
 * @jeli/db: dist/jdb.js (global `jdb` when loaded with a script tag)
 */
export = jdb;
export as namespace jdb;

declare function jdb(name: string, version?: number | string): jdb.Opener;

declare namespace jdb {
    /** Built-in: memory, localStorage, sessionStorage. Others must be registered with storageAdapter.add(). */
    type StorageName = 'memory' | 'localStorage' | 'sessionStorage' | 'indexeddb' | 'sql' | 'flatfile' | (string & {});

    const storageAdapter: {
        add(name: string | string[], adapter: StorageAdapterConstructor, replace?: boolean): typeof storageAdapter;
        get(name: string): StorageAdapterConstructor | undefined;
    };

    /** Register the sync and realtime bundles as 'sync-connector' and 'realtime-connector'. */
    const connectors: {
        register(name: 'sync-connector' | 'realtime-connector' | (string & {}), connector: new (config: any, isExistingDB?: boolean) => any): void;
        use(name: string): new (config: any, isExistingDB?: boolean) => any;
    };

    const plugins: {
        get(name: string): JQlPlugin | undefined;
        jQl(name: string, plugin: JQlPlugin): typeof plugins;
        disablePlugins(names: string[]): void;
        enablePlugins(names: string[]): void;
    };

    /** Server settings, set in app code with FoHttp.client(). */
    interface HttpClientConfig {
        /** Defaults to the name of the DB the client is opened with. */
        appName?: string;
        serviceHost?: string | null;
        /** Defaults to "_". */
        organisation?: string;
        nonce?: string;
        /** Sets Authorization from each route's AUTH_TYPE (runs before interceptor). */
        auth?: { appKey?: string; token?(org: string, app: string): any } | null;
        /** Called for every outgoing request, e.g. to add headers. */
        interceptor?: ((options: Record<string, any>, route: ApiRoute) => any) | null;
        /** Custom request function used instead of the internal XHR. */
        ajax?: ((options: Record<string, any>) => Promise<any>) | null;
        routes?: any;
    }

    /** From FoHttp.client() (@jeli/db/dist/http.js); pass to open({ http }) or use without a DB. */
    interface HttpClient extends HttpClientConfig {
        routes: any;
        build(req: TransportRequest): Record<string, any>;
        send(options: Record<string, any>): Promise<any>;
        request(req: string | TransportRequest): Promise<any>;
        loadRoutes(): Promise<any>;
    }

    interface TransportRequest {
        path: string;
        method?: string;
        tbl?: string | string[];
        data?: any;
        cache?: any;
        URL?: string;
        withClient?: { organisation?: string; application?: string; appKey?: string };
        responseType?: XMLHttpRequestResponseType;
    }

    /** FoHttp.API: the platform routes shared by every client. */
    interface ApiMapping {
        get(): ApiRoute[];
        get(url: string): ApiRoute | undefined;
        set(routes: ApiRoute | ApiRoute[]): void;
        remove(url: string): void;
        clear(): void;
    }

    const EVENT_TYPES: { ONCREATE: 'onCreate'; ONUPGRADE: 'onUpgrade' };

    interface Opener {
        open(options?: OpenOptions): OpenPromise;
        /** Sets isClientMode. */
        isClientMode(): Pick<Opener, 'open' | 'requiresLogin'>;
        /** Sets isLoginRequired. */
        requiresLogin(): Pick<Opener, 'open'>;
    }

    interface OpenOptions {
        storage?: StorageName;
        /** Local storage key, defaults to the database name; set one per environment to keep their data apart. */
        storageName?: string | null;
        /** Server client from FoHttp.client(); without it the DB is offline only. */
        http?: HttpClient | null;
        /** Push each write to the server as it happens. */
        live?: boolean;
        /** true, or the tables whose writes are not synced. */
        ignoreSync?: boolean | string[];
        isClientMode?: boolean;
        isLoginRequired?: boolean;
        /** Local or remote folder holding the schema files. */
        schemaPath?: string | null;
        /** Load the schema from a FrontendOnly backend. */
        useFrontendOnlySchema?: boolean | { loadData?: string[]; maximumRetries?: number; ttl?: string };
        /** Reload tables whose server schema changed once the schema sync interval passed. */
        alwaysCheckSchema?: boolean;
        /** Use a WebSocket for realtime updates. */
        enableSocket?: boolean;
        /** Fetch the app's routes from /functions on open (default true); turn off when they are bundled. */
        loadFunctions?: boolean;
        /** @deprecated use loadFunctions: false */
        disableApiLoading?: boolean;
        /** Wait for the app's api mapping before resolving open() (default true). */
        waitApiToLoad?: boolean;
        /** Open without the server schema when it is unreachable; reasons land in the open event's `warnings`. */
        openOnNetworkError?: boolean;
        /** Encryption key used by storage adapters that support it. */
        key?: string | null;
        /** Passed to storage adapters (sql, flatfile). */
        location?: string;
        folderPath?: string;
        [option: string]: any;
    }

    interface HttpRequest {
        url: string;
        type: string;
        data?: any;
        headers: Record<string, string>;
        dataType?: string;
        contentType?: string | false;
        cache?: boolean;
        [key: string]: any;
    }

    interface RequestState {
        METHOD: string;
        URL: string;
        AUTH_TYPE: number;
        CACHE?: string;
        PRIVATE_API?: boolean;
    }

    interface ApiRoute {
        URL: string;
        METHOD: string;
        AUTH_TYPE?: number;
        regex?: string;
        [key: string]: any;
    }

    interface OpenWarning {
        source: string;
        kind: 'origin' | 'network' | 'error';
        status?: number;
        origin: string;
        message: string;
    }

    interface OpenEvent<R = Database> {
        result: R;
        message?: string;
        type?: 'createMode' | 'upgradeMode' | 'existMode' | 'loginMode';
        mode?: 'errorMode' | 'deleteMode';
        errorCode?: number;
        warnings: OpenWarning[];
    }

    type OpenHook = (event: OpenEvent, next: () => void) => void;

    interface OpenPromise extends DBPromise<OpenEvent<Database | LoginDatabase>> {
        /** Runs when the database is created; call next() to finish opening. */
        onCreate(fn?: OpenHook): this;
        /** Runs when the version number goes up; call next() to finish opening. */
        onUpgrade(fn?: OpenHook): this;
    }

    interface DBPromise<T = any> extends Promise<T> {
        then<R1 = T, R2 = never>(onfulfilled?: ((value: T) => R1 | PromiseLike<R1>) | null, onrejected?: ((reason: any) => R2 | PromiseLike<R2>) | null): DBPromise<R1 | R2>;
        onSuccess<R = T>(fn: (value: T) => R | PromiseLike<R>): DBPromise<R>;
        onError<R = never>(fn: (reason: any) => R | PromiseLike<R>): DBPromise<T | R>;
    }

    interface SuccessEvent<R = { message: string }> {
        state: string;
        status: 'success';
        result: R;
        code: 200;
    }

    interface ErrorEvent {
        message: string;
        status: 'error';
        code: 400;
    }

    interface ApiRequest {
        path: string;
        method?: string;
        data?: any;
        tbl?: string;
        AUTH_TYPE?: number;
        cache?: boolean | { cacheId: string; ttl: number };
        withClient?: any;
    }

    /** Available in every mode, including login mode. */
    interface DatabaseBase {
        readonly name: string;
        readonly version: number;
        /** Calls a route from the api mapping; rejects with code API_NOT_MAPPED for an unknown route. */
        api<R = any>(path: string, data?: any): Promise<SuccessEvent<R>>;
        api<R = any>(request: ApiRequest): Promise<SuccessEvent<R>>;
        close(dropDatabase?: boolean): any;
        info(): TableInfo[];
        /** Reloads tables whose server schema changed since this browser cached it. */
        refreshSchema(): Promise<any>;
        jQl<R = any>(query: string | string[], handler?: EventHandler | null, params?: any): Promise<R>;
    }

    /** Returned while isLoginRequired is set: only api(), close(), info() and jQl(). */
    interface LoginDatabase extends DatabaseBase {}

    interface Database extends DatabaseBase {
        env: DatabaseEnv;
        schema: PublicSchema;
        helpers: { list: any[]; add(help: any): void; get(): any[]; overwrite(helps: any[]): void };
        /** Present when opened with an http client. */
        clientService?: ClientService;

        table(name: string, mode?: string): Table;
        transaction(table: string | string[], mode?: TransactionMode): Transaction;
        batchTransaction(transactions: BatchTransaction[], rollBackOnError?: boolean): Promise<any>;
        createTbl(name: string, columns?: TableColumns | TableColumns[], definition?: Record<string, any>, ignoreInstance?: boolean): {
            state: 'create';
            result: Table | null;
            errorCode: number | null;
            message: string;
        };
        truncate(syncToServer?: boolean): Promise<SuccessEvent>;
        drop(flag: boolean, db?: string, localOnly?: boolean): any;
        rename(newName: string): Promise<any>;
        storeProc(): StoreProcedure;
        /** Needs the realtime-connector registered. */
        onUpdate(config?: Record<string, any>): RealtimeConnector;
        getConnector<C = any>(name: string, config?: any): C;
        /** Needs the sync-connector registered. */
        sync(config: { table?: string | string[]; force?: boolean; syncData?: boolean }): Promise<any>;
        /** Pushes every pending write to the server. */
        syncAll(stopOnFailedTransaction?: boolean): Promise<any>;
        /** Drops the pending sync of these rows; the rows stay. */
        discardPending(table: string, refs: string[]): this;
        /** Drops imported tables that were never synced; synced ones are returned in `kept`. */
        discardLocalTables(tables: string[]): { discarded: string[]; kept: string[] };
        export(table: string | 'all', type?: 'csv' | 'json' | 'jql' | 'html' | (string & {}), title?: string): {
            initialize(): any;
        };
        import(table?: string, isSchema?: boolean, handler?: ImportHandler): Importer;
        replicate(definition: { name?: string; [key: string]: any }): void;
    }

    interface DatabaseEnv {
        readonly name: string;
        readonly dataTypes: any;
        readonly requestMapping: any;
        logger(): any;
        resource(): any;
        /** Storage used, e.g. "12.40 KB". */
        usage(): string;
    }

    interface PublicSchema {
        export(options: { version: number | string; [key: string]: any }): any;
        add(options: { schemaData: any }): DBPromise<string>;
        /** An empty row for the table, with values taken from `values` where given. */
        getTableModel(table: string, values?: Record<string, any>): Record<string, any> | undefined;
    }

    interface ImportHandler {
        logService?: (message: any) => void;
        onSelect?: (...args: any[]) => void;
        /** Skip tables that already exist (default true). */
        skipExisting?: boolean;
    }

    interface Importer {
        selectFile(): Promise<any>;
        fromFile(file: File | Blob): Promise<any>;
        fromText(content: string, type?: string): Promise<any>;
        fromUrl(url: string, type?: string): Promise<any>;
        /** Downloads a URL without importing it. */
        readUrl(url: string, type?: string): Promise<{ content: string; type: string }>;
        /** What an import would do, without changing anything. */
        preview(content: string, type?: string): any;
    }

    interface EventHandler {
        onSuccess?(value: any): void;
        onError?(reason: any): void;
    }

    type TransactionMode = 'read' | 'write' | 'readwrite' | 'writeonly' | (string & {});

    /** insert/insertReplace/update/delete need a write mode, select/qsl a read mode. */
    interface Transaction {
        insert(data: any[], hardInsert?: boolean, table?: string): this;
        insertReplace(data: any[], updateRef?: string): this;
        /** Each entry is [where, changes]. */
        update(records: Array<[where: any, changes: Record<string, any>]>, table?: string): this;
        delete(where: any, table?: string): this;
        dataProcessing(process: boolean): this;
        select(fields: string, definition?: SelectDefinition): SelectQuery;
        /** findby<column>(value, fields?) for each column. */
        qsl(): Record<string, (value: any, fields?: string) => Promise<any>>;
        getError(): string[];
        hasError(): boolean;
        cleanup(): void;
        execute(disablePushToServer?: boolean, fromBatch?: boolean, rollbackOnError?: boolean): Promise<any>;
    }

    interface SelectDefinition {
        where?: any;
        like?: string;
        in?: any[];
        limit?: number | string;
        orderBy?: string | Record<string, any>;
        groupBy?: string;
        groupByStrict?: string;
        aggregate?: any;
        ref?: boolean;
        join?: JoinDefinition[];
    }

    interface JoinDefinition {
        table: string;
        on: string;
        type?: string;
        where?: any;
        fields?: string;
        [key: string]: any;
    }

    interface SelectQuery {
        join(definition: JoinDefinition): this;
        where(where: any): this;
        limit(limit: number | string): this;
        orderBy(orderBy: string | Record<string, any>): this;
        groupBy(key: string): this;
        groupByStrict(key: string): this;
        aggregate(definition: any): this;
        execute(condition?: any): Promise<SelectEvent>;
    }

    interface SelectEvent<T = any> {
        state: 'select';
        timing: number;
        pagination?: any;
        /** Takes the rows out of the event (a second call returns an empty array). */
        getResult(): T[];
        first(prop?: string): any;
        last(prop?: string): any;
        limit(start: number, end?: number): T[];
        jDBNumRows(): number;
        getRow(index: number): T;
        openCursor(fn: (cursor: SelectCursor<T>) => void): void;
    }

    interface SelectCursor<T = any> {
        result: { value: T };
        continue(): void;
        prev(): void;
        index(): number;
        hasNext(): boolean;
    }

    interface InsertEvent {
        state: 'insert';
        table: string;
        refs: string[];
        result: any;
        lastInsertId(): number;
    }

    interface UpdateEvent {
        state: 'update';
        table: string;
        totalUpdated: number;
        timing: number;
        message: string;
        refs: string[];
    }

    interface DeleteEvent {
        state: 'delete';
        table: string;
        timing: number;
        message: string;
    }

    interface BatchTransaction {
        type: 'insert' | 'update' | 'delete';
        table: string;
        data?: any;
        query?: any;
        hardInsert?: boolean;
    }

    interface Table {
        info: { _DBNAME_: string; tableName: string };
        readonly columns: Record<string, ColumnDefinition>;
        alter: TableAlter;
        getModel(data?: any): any;
        update(definition: Record<string, any>): void;
        drop(flag: boolean): SuccessEvent | ErrorEvent;
        truncate(flag: boolean): SuccessEvent | ErrorEvent;
        rename(newName: string): SuccessEvent | ErrorEvent | string;
    }

    interface TableAlter {
        add: TableAlterAdd;
        drop(column: string): any;
        rename(oldName: string, newName: string): any;
    }

    interface TableAlterAdd {
        column(name: string, definition: ColumnDefinition): any;
        index(name: string, settings?: any): any;
        mode(mode: string): any;
        primary(key: string): any;
        foreign(key: string, table: string): any;
    }

    type TableColumns = Record<string, ColumnDefinition>;

    interface ColumnDefinition {
        type: string;
        defaultValue?: any;
        AUTO_INCREMENT?: boolean;
        PRIMARY_KEY?: boolean;
        NOT_NULL?: boolean;
        ON_UPDATE?: string;
        [key: string]: any;
    }

    interface TableInfo {
        name: string;
        records: number;
        columns: TableColumns[];
        primaryKey: string | null;
        foreignKey: any;
        allowedMode: any;
        lastModified: number;
        index: Record<string, any>;
        alias: string;
        policies: { read: string[]; write: string[] };
    }

    interface StoreProcedure {
        create(name: string, query: string | string[]): this;
        remove(name: string): void;
        execute(name: string, params?: any): DBPromise<any>;
    }

    interface ClientService {
        getByRef(table: string, query: any): Promise<any>;
        getAll(table: string, query: any, byQueryId?: boolean): Promise<any>;
        getOne(table: string, query: any): Promise<any>;
        pull(table: string, requestData: any, params?: any, byQueryId?: boolean): Promise<any>;
        push(table: string, type: string, data: any): Promise<any>;
        query(query: any, replacer?: any, cacheOptions?: any): Promise<any>;
        fetch(query: any, replacer?: any, cacheOptions?: any): Promise<any>;
        getNumRows(param: any, table: string): Promise<any>;
    }

    interface RealtimeConnector {
        options: Record<string, any>;
        events: any;
        start(callback?: (event: any) => void): void;
        disconnect(): void;
        joinChannel(name: string, userId: string): any;
        getChannel(name: string): any;
        createChannel(channel: { name: string; [key: string]: any }, disableSending?: boolean): any;
    }

    interface JQlPlugin {
        help?: string[];
        schema?: Record<string, any>;
        requiresParam?: boolean;
        disabled?: boolean;
        fn: (query: any, handler: EventHandler) => (db: Database) => void;
        [key: string]: any;
    }

    interface StorageAdapterConfig {
        type: string;
        name: string;
        location: string;
        key: string;
        folderPath: string;
        [key: string]: any;
    }

    type StorageAdapterConstructor = new (config: StorageAdapterConfig, storageUtils: any, callback: () => void) => any;
}
