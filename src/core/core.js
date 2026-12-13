/**
 * @method Database
 * @param {*} name 
 * @param {*} version 
 * 
 * This is the core Method that create the database instance
 * private methods includes
 * requiresLogin()
 * isClientMode()
 * open() : promise
 * 
 * @return instance
 */
function Database(name, version) {
    var jeliInstance = {};
    var version = parseInt(version || "1");
    var inProduction = false;
    var _activeDBApi = null;
    var requestMapping = null;
    var dbConfig = Object({
        // set to true to notify application is live and should manage syncing
        live: !1,
        // provide URL for request eg(https://api.frontendonly.com)
        serviceHost: null,
        // provide an interceptor the will be called for all outgoing request
        // this is usefull for adding authorization header to outgoing request
        interceptor: null,
        // { appKey, token(org, app) }: sets Authorization from each route's AUTH_TYPE (runs before interceptor)
        auth: null,
        // provide a custom XHR that will be used for all request
        // default to internal XHR
        $ajax: null,
        // set the storage path you prefer
        // supported are memory|localstorage|sessionStorage|indexeddb|sql|flatfile
        storage: 'memory',
        // local storage key for this DB, defaults to its name; set one per environment to keep their data apart
        storageName: null,
        isClientMode: false,
        isLoginRequired: false,
        // DB schema will be loaded from path
        // it can be a local path or external path but we recommend loading schema through fo 
        schemaPath: null,
        /**
         * set to always load schema from frontendOnly
         * value true | { loadData: [TABLE_NAMES], maximumRetries: 10, ttl: 1d }
         * ttl = limit // define in d=days,w=weeks,m=month
         */ 
        useFrontendOnlySchema: false,
        // set to true to ignore syncing data to server
        ignoreSync: false,
        // organisation needed when connecting to frontendOnly server
        // 
        organisation: "_",
        version: version,
        /**
         * introduced in version 2.0.0
         * it is advised to only use this in dev env and not in prod
         * versions should always be upgraded when schema changes to keep everything in sync
         * 
         */
        alwaysCheckSchema: false,
        /**
         * set to true to use WS for realtime data
         */
        enableSocket: false,
        /**
         * wait for api to load before starting DB
         */
        waitApiToLoad: true,
        // DB key for encrytion and decryption
        key: null,
        // open without the server schema when it is unreachable (e.g. CORS); reasons land in jeliInstance.warnings
        openOnNetworkError: false
    });

    const dbPromiseExtension = new DBPromiseExtension(
        /**
         * Upgrade and onCreate Registery
         * @param {*} state 
         * @param {*} triggerState 
         */
        (_, next) => next(), ['onUpgrade', 'onCreate']);

    /**
     * 
     * @param {*} config 
     * {
     *  disableApiLoading: false
     *  isClientMode: false,
     *  isLoginRequired: false
     *  serviceHost: ""
     *  live: false
     *  
     * }
     */
    function open(userConfig) {
        Object.assign(dbConfig, userConfig);
        jeliInstance.warnings = [];
        inProduction = dbConfig.isClientMode || false;
        return new DBPromise(function (resolve, reject) {
            if (name) {
                //set the current active DB
                // a failed open must not leave the DB marked open, or every retry throws "already open"
                var failOpen = err => privateApi.closeDB(name).then(() => reject(err));
                privateApi
                    .setActiveDB(name)
                    .setStorage(name, dbConfig, () => onOpenDataBase(resolve, failOpen));
            } else {
                jeliInstance.message = "There was an error creating your DB, either DB name or version number is missing";
                jeliInstance.mode = "errorMode";
                jeliInstance.errorCode = 101;
                //reject the request
                reject(jeliInstance);
            }
        }, dbPromiseExtension.handlers);
    }

    /**
     * 
     * @param {*} resolve 
     * @param {*} reject 
     * @returns 
     */
    function onOpenDataBase(resolve, reject) {
        var continueProcess = () => startDB(resolve, reject);
        /**
         * set isOpened flag to true
         * so that debugging is not posible when in production
         **/
        _activeDBApi = privateApi.getActiveDB(name);
        if (_activeDBApi.open()) {
            if (!dbConfig.isLoginRequired) {
                errorBuilder("The DB you re trying to access is already open, please close the DB and try again later");
            }
            // increment our instance
            // usefull when closing DB
            _activeDBApi.incrementInstance();
        } else if (!_activeDBApi.instance) {
            //set production flag
            //register our configuration
            requestMapping = RequestMapping.createInstance(name);
            _activeDBApi
                .incrementInstance()
                .get(constants.RESOLVERS)
                .register(dbConfig)
                .register('inProduction', inProduction)
                .register('requestMapping', requestMapping);
        }
        /**
         * initialize the deleteManager
         * check if DB exists in the delete storage
         * @return {boolean} 
         */
        var deleteManagerInstance = _activeDBApi.get(constants.RESOLVERS).deleteManager(name).init();
        /**
         * Database is deleted
         * initializeDeleteMode
         */
        if (deleteManagerInstance.isDeletedDataBase()) {
            jeliInstance.message = name + " database is deleted and pending sync, to re-initialize this Database please clean-up storage.";
            jeliInstance.mode = "deleteMode";
            jeliInstance.result = new DatabaseDeletedInstance(name, version);
            return reject(jeliInstance);
        }

        /**
         * This is useful when client trys to login in user before loading the DB
         * 
         * */
        if (dbConfig.isLoginRequired) {
            /**
             * @method startLoginMode
             * During this phase limited method are availabe to the Database instance
             * methods: _users(), close(), api()
             */
            jeliInstance.result = new DatabaseLoginInstance(name, version);
            //set Login Mode
            jeliInstance.type = "loginMode";
            jeliInstance.message = "DB Authentication Mode!!";
            return resolve(jeliInstance);
        }

        /**
         * load api before continue process
         */
        if (!dbConfig.disableApiLoading && dbConfig.serviceHost && requestMapping) {
            var apiMappingRequest = requestMapping.resolveCustomApis();
            if (dbConfig.waitApiToLoad) {
                apiMappingRequest.then(continueProcess, err => {
                    addWarning('functions', err);
                    continueProcess();
                });
            } else {
                apiMappingRequest.then(null, err => addWarning('functions', err));
                continueProcess();
            }
            requestMapping = apiMappingRequest = null;
        } else {
            continueProcess();
        }
    }



    // network: blocked (CORS) or unreachable; origin: the server refused this site's origin; database: the server has none
    function blockedKind(err) {
        var data = (err && err.netData) || err || {};
        if (data.type === 'jOriginException') return 'origin';
        if (data.status === 0) return 'network';
        if (data.status === 503 && /database_connection_required/.test((err && err.message) || '')) return 'database';
        return null;
    }

    function addWarning(source, err) {
        var data = (err && err.netData) || err || {};
        var kind = blockedKind(err) || 'error';
        var host = dbConfig.serviceHost || 'the server';
        var origin = (data.reason && data.reason.origin) || ((typeof location !== 'undefined' && location.origin) ? location.origin : 'this origin');
        var message;
        if (kind === 'origin') {
            message = 'Could not load ' + source + ': ' + host + ' refused requests from ' + origin + ' because it is not in the application\'s whitelisted domains.';
        } else if (kind === 'database') {
            message = 'Could not load ' + source + ': ' + host + ' has no database connection, so tables, queries and data are not available.';
        } else if (kind === 'network') {
            message = 'Could not load ' + source + ' from ' + host + ': the request was blocked or the server is unreachable. This is usually CORS: the server does not allow requests from ' + origin + '.';
        } else {
            message = 'Could not load ' + source + ' from ' + host + (data.status ? ' (status ' + data.status + ')' : '') + ((err && err.message) ? ': ' + err.message : '.');
        }
        jeliInstance.warnings.push({ source: source, kind: kind, status: data.status, origin: origin, message: message });
    }

    // Start DB
    function startDB(resolve, reject) {
        /**
         * Create a new DB Event 
         * DB will be updated with data
         * Only if onUpgrade Function is initilaized
         * set upgrade mode
         **/
        const nextSyncDataVar = privateApi.storeMapping.nextSchemaSyncDate;
        var dbChecker = privateApi.get(name, ['version', 'tables', nextSyncDataVar]) || false;
        jeliInstance.result = DatabaseInstance.createInstance(name, version, dbChecker && dbChecker.version);
        var schemaManager = SchemaManager.createInstance(jeliInstance.result, version, dbChecker.version || 1, dbConfig.schemaPath);
        var _allDone = (nextSyncDate) => {
            if (nextSyncDate){
                _activeDBApi.get(constants.STORAGE).setItem(nextSyncDataVar, nextSyncDate); 
            }
            resolve(jeliInstance);
        };

        // returns a next function for eventing
        var nextCallack = eventType => () => dbPromiseExtension.call(eventType, [jeliInstance, _allDone]);
        // no nextSyncDate on fallback, so the next open retries the schema
        var openOrReject = fallback => err => {
            if (!dbConfig.openOnNetworkError || !blockedKind(err)) return reject(err);
            addWarning('the database schema', err);
            fallback();
        };

        /**
         * dataBase exists
         */
        if (dbChecker && dbChecker.version) {
            initializeExistMode();
        } else {
            initializeCreateNewMode();
        }


        function initializeExistMode() {
            if (dbChecker && isequal(dbChecker.version, version)) {
                //set exists mode
                // validate versions
                jeliInstance.message = name + " DB already exists with version no:(" + dbChecker.version;
                jeliInstance.message += "), having " + Object.keys(dbChecker.tables).length + " tables";
                jeliInstance.type = "existMode";

                /**
                 * check for updated schema from FO service
                 */
                if (dbConfig.useFrontendOnlySchema && dbConfig.alwaysCheckSchema && (dbChecker[nextSyncDataVar] || 0) <= Date.now()) {
                    ServerSchemaLoader(name, version, dbConfig.useFrontendOnlySchema).then(_allDone, openOrReject(() => _allDone()));
                } else {
                    _allDone();
                }
            } else {
                //set Message
                // DB is already created but versioning is different
                jeliInstance.message = name + " DB was successfully upgraded to version(" + version + ")";
                jeliInstance.type = "upgradeMode";
                // save the version
                _activeDBApi.get(constants.STORAGE).setItem('version', version);
                /**
                 * trigger schema upgrade check
                 */
                schemaManager.upgrade(nextCallack(Database.EVENT_TYPES.ONUPGRADE));
            }
        }


        function initializeCreateNewMode() {
            /**
             * create our database instance
             */
            jeliInstance.type = "createMode";
            //set Message
            jeliInstance.message = name + " DB was successfully created!!";
            /**
             * start schema loading
             * trigger our create and update mode
             */
            if (dbConfig.useFrontendOnlySchema) {
                ServerSchemaLoader(name, version, dbConfig.useFrontendOnlySchema).then(nextCallack(Database.EVENT_TYPES.ONCREATE), openOrReject(() => {
                    createEmptySchema();
                    _allDone();
                }));
            } else {
                schemaManager.create(nextCallack(Database.EVENT_TYPES.ONCREATE), createEmptySchema);
            }
        }

        function createEmptySchema() {
            _activeDBApi.get(constants.RESOURCEMANAGER).setResource({
                started: +new Date,
                lastUpdated: +new Date,
                resourceManager: {},
                lastSyncedDate: null
            });
            // store the DB version
            privateApi.storageFacade.broadcast(name, DB_EVENT_NAMES.RESOLVE_SCHEMA, [version, {}]);
        }
    }


    /**
     * Don't call this function except you re in procution
     **/
    function isClient() {
        //set inproduction to true
        dbConfig.isClientMode = true;
        return ({
            open: open,
            requiresLogin: requiresLogin
        });
    }

    function requiresLogin() {
        dbConfig.isLoginRequired = true;
        return ({
            open: open
        });
    }



    //return a promise
    return ({
        open: open,
        isClientMode: isClient,
        requiresLogin: requiresLogin
    });
}

/**
 * register global AJAX interceptor to JDB plugins
 */
Database.registerGlobalInterceptor = function (type, fn) {
    if (!_globalInterceptors.has(type)) {
        _globalInterceptors.set(type, []);
    }

    _globalInterceptors.get(type).push(fn);

    return this;
};

Database.plugins = PluginsInstance;
Database.storageAdapter = StorageAdapter;
Database.connectors =  ConnectorAdapter;
// register instance of ApiMapper
Database.API = ApiMapper;
Database.EVENT_TYPES = {
    ONCREATE: 'onCreate',
    ONUPGRADE: 'onUpgrade'
};