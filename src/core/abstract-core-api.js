class privateApi {
    static accessStorage = 'jEliAccessToken';
    static stack = [];
    static _activeDatabase = null;
    static databaseContainer = new Map();
    static storeMapping = {
        delRecordName: "_d_",
        resourceName: "_r_",
        pendingSync: "_l_",
        nextSchemaSyncDate: '_nsd_'
    };
    /**
    * 
    * @param {*} fn 
    */
    static fireEvent = (function () {
        'use strict';
        var inUpdateProgress = 0;
        return function (callback) {
            if (inUpdateProgress) {
                setTimeout(function () {
                    inUpdateProgress = 0;
                    callback();
                }, 1000);

                return;
            }
            callback();
            inUpdateProgress = 1;
        }
    })();

    static storageFacade = {
        get: (item, db) => {
            return privateApi.getStorage(db).getItem(item);
        },
        remove: name => {
            privateApi.getStorage().removeItem(name);
            return true;
        },
        set: (key, value, db) => {
            if (key && value) {
                privateApi.getStorage(db).setItem(key, value);
            }
        },
        broadcast: (db, eventName, args) => {
            privateApi.getStorage(db).broadcast(eventName, args);
        },
        drop: (name, next) => {
            privateApi.getStorage(name).clear(next);
        }
    };

    static get constants() {
        return constants
    }

    static get DB_EVENT_NAMES() {
        return DB_EVENT_NAMES
    }

    /**
     * 
     * @param {*} name 
     */
    static setActiveDB(name) {
        // open the DB
        if (!this.databaseContainer.has(name)) {
            this.databaseContainer.set(name, new AbstractContainer(name));
            this._activeDatabase = name;
        } else if (!isequal(this._activeDatabase, name)) {
            this._activeDatabase = name;
        }

        return this;
    };

    static getStorage(db) {
        return this.databaseContainer.get(db || this._activeDatabase).get(constants.STORAGE);
    }

    static tableExists(dbName, tableName) {
        return this.getStorage(dbName).isExists(tableName);
    }

    static renameDatabaseContainer(oldName, newName) {
        if (this.databaseContainer.has(oldName)) {
            this.databaseContainer.set(newName, this.databaseContainer.get(oldName));
            this.databaseContainer.delete(oldName)
        }
    }

    /**
     * 
     * @param {*} name 
     * @param {*} properties 
     */
    static get(name, properties) {
        if (!this.databaseContainer.has(name)) {
            return null;
        }

        const _db = this.getStorage(name).getItem();
        if (properties) {
            if (isarray(properties)) {
                var _ret = {};
                properties.forEach(function (key) {
                    _ret[key] = _db[key];
                });

                return _ret;
            }

            return _db[properties];
        }

        return _db;
    };

    /**
     * 
     * @param {*} dbName 
     * @param {*} tableName 
     */
    static getTable(dbName, tableName, extendable) {
        const db = this.getStorage(dbName);
        let ret = null;

        if (!db.isExists(tableName)) {
            return ret;
        }

        ret = db.getItem(tableName) || null;

        return extendable ? Object.assign({}, ret) : ret;
    };

    /**
     * use this api to get table data
     * @param {*} dbName 
     * @param {*} tableName 
     * @returns
     */
    static getTableData(dbName, tableName) {
        const db = this.getStorage(dbName);
        /**
         * check for table existence
         */
        if (!db || !db.isExists(tableName)) return [];

        return db.getItem(`${tableName}:data`) || [];
    }

    /**
     * 
     * @param {*} data 
     * @param {*} refs 
     */
    static getDataByRefs(data, refs) {
        return [].filter.call(data, item => {
            return refs.includes(item._ref || item._id);
        });
    };

    static generateStruct(cache) {
        const ret = { tables: {}, version: cache.get('version'), _nsd_: cache.get(this.storeMapping.nextSchemaSyncDate) };
        const resources = cache.get(this.storeMapping.resourceName);
        if (resources && resources.resourceManager) {
            Object.keys(resources.resourceManager).forEach(attachObject);
        }

        function attachObject(tbl) {
            if (cache.has(tbl)) {
                Object.defineProperty(ret.tables, tbl, {
                    get: ()  => cache.get(tbl),
                    enumerable: true
                });
            }
        }
        return ret;
    };

    /**
     * 
     * @param {*} db 
     * @param {*} removeIgnoredTables 
     * @returns 
     */
    static getDBTableNames(db, removeIgnoredTables) {
        let tableNames = Object.keys(this.get(db || this._activeDatabase, 'tables'));
        if (removeIgnoredTables) {
            const ignoreSync = this.getConfigData('ignoreSync', db);
            if (Array.isArray(ignoreSync)){
                tableNames = tableNames.filter(tbl => !ignoreSync.includes(tbl));
            }
        }
        return tableNames;
    };


    /**
     * 
     * @param {*} db 
     * @param {*} tbl 
     */
    static getTableCheckSum(db, tbl) {
        const table = this.getTable(db, tbl);
        return ({
            current: table ? table._hash : null,
            previous: table ? table._previousHash : null
        });
    };

    /**
     * 
     * @param {*} name 
     */
    static isOpen(name) {
        return this.databaseContainer.get(name).open();        
    }

    /**
     * 
     * @param {*} name 
     * @param {*} removeFromStorage 
     */
    static closeDB(name, removeFromStorage) {
        return new Promise((resolve) => {
            var openedDb = this.databaseContainer.get(name);
            if (!openedDb) return resolve(null);

            openedDb.decrementInstance();
            // every path resolves, callers chain a reload or redirect on it
            if (openedDb.instance) return resolve(null);
            openedDb.close();
            if (!removeFromStorage) return resolve(null);
            openedDb
                .get(constants.RESOURCEMANAGER)
                .removeResource();
            // destroy the DB instance
            this.storageFacade.drop(name, resolve);
            this.databaseContainer.delete(name);
        });
    };

    /**
     * 
     * @param {*} req 
     */
    static getActiveDB(requestDB) {
        return this.databaseContainer.get(requestDB || this._activeDatabase);
    };

    /**
     * 
     * @param {*} name 
     * @param {*} db 
     */
    static getConfigData(prop, db) {
        return this.getActiveDB(db).get(constants.RESOLVERS).getResolvers(prop) || '';
    };

    /**
     * remove the required application
     * @param {*} db 
     * @param {*} forceDelete 
     */
    static removeDB(db, forceDelete) {
        /**
         * check if database exists before proceeding
         */
        if (this.databaseContainer.has(db)) {
            const databaseInstance = this.getActiveDB(db);
            const _resource = databaseInstance.get(constants.RESOURCEMANAGER);
            const databaseResources = (_resource.getResource() || {});
            const removeAll = (databaseResources.lastSyncedDate && !forceDelete);
            databaseInstance.close();

            // destroy the DB instance
            // drop all tables
            const tableList = _resource.getTableNames();
            if (tableList) {
                tableList.forEach((tableName) => {
                    this.storageFacade.broadcast(db, DB_EVENT_NAMES.DROP_TABLE, [tableName]);
                });
            }
            // remove other storage
            const storageAdapter = databaseInstance.get(constants.STORAGE);
            storageAdapter.removeItem(this.storeMapping.pendingSync);
            storageAdapter.removeItem('version');
            _resource.removeResource();


            /**
             * only store deleted records when db is synced
             */
            if (removeAll) {
                this.updateDeletedRecord('database', {
                    db,
                    lastSyncedDate: databaseResources.lastSyncedDate
                });
            } else {
                databaseInstance.get(constants.RECORDRESOLVERS).destroy();
                this.databaseContainer.delete(db);
            }

            return dbSuccessPromiseObject('drop', 'Database(' + db + ') have been dropped.');
        }

        return dbErrorPromiseObject('Unable to drop Database(' + db + ') or it does not exists.');
    };

    /**
     * Truncate a table
     * @param {*} dbName 
     * @param {*} tableName 
     */
    static truncateTable(dbName, tableName) {
        // update the DB
        this.updateDB(dbName, tableName, (table) => {
            table._hash = '';
            table._records = table.lastInsertId = 0;
        });
        // broadcast event
        this.storageFacade.broadcast(dbName, DB_EVENT_NAMES.TRUNCATE_TABLE, [tableName]);
    }

    /**
     * 
     * @param {*} config 
     * @param {*} callback 
     */
    static setStorage(dbName, config, callback) {
        // storageName keeps separate local copies of one DB (e.g. per environment)
        const storageName = config.storageName || dbName;
        const container = privateApi.databaseContainer.get(dbName);
        if (container.has(constants.STORAGE) && container.storageName === storageName) {
            callback();
            return;
        }
        container.storageName = storageName;

        /**
         * default storage to memory
         * when invalid storage property
         */
        const storageInit = Database.storageAdapter.get(config.storage || 'memory');
        const _activeDBInstance = privateApi.getActiveDB(dbName);

        if (isfunction(storageInit)) {
            var dbToStorageInstance = Object.create({
                generateStruct: privateApi.generateStruct,
                eventNames: DB_EVENT_NAMES,
                storeMapping: privateApi.storeMapping
            });

            _activeDBInstance.set(constants.STORAGE, new storageInit({
                type: config.storage,
                name: storageName,
                location: config.location || 'default',
                key: config.key || GUID(),
                folderPath: config.folderPath || '/tmp/',
                encrypt: config.encrypt || false
            }, dbToStorageInstance, callback));
        } else {
            errorBuilder(config.storage + " doesn't exists");
        }
    };

    /**
     * 
     * @param {*} db 
     * @param {*} tbl 
     * @param {*} records
     */
    static resolveUpdate(db, tbl, records) {
        const canUpdate = (db && tbl);
        const tblData = privateApi.getTableData(db, tbl);
        const exisitingRefs = tblData.map(item => (item._ref || item._id));
        const types = ['insert', 'update', 'delete', 'insertReplace', 'retain'].filter(key => !!records[key]);
        const _ret = {
            update: { data: [], refs: [] },
            delete: { data: [], refs: [] },
            insert: { data: [], refs: [] },
            insertReplace: { data: [], refs: [] }
        };

        /**
         * 
         * @param {*} accum 
         * @param {*} item 
         * @returns 
         */
        // updates written through stored queries carry the primary key but no _ref/_id
        const primaryKey = canUpdate ? (privateApi.getTable(db, tbl) || {}).primaryKey : null;
        const findIndex = item => {
            const refId = item._ref || item._id;
            if (refId) return exisitingRefs.indexOf(refId);
            const keyValue = primaryKey ? (item._data || item)[primaryKey] : undefined;
            if (keyValue === undefined) return -1;
            return tblData.findIndex(row => (row._data || row)[primaryKey] === keyValue);
        };

        const pushUpdate = (accum, item) => {
            const idx = findIndex(item);
            const refId = idx > -1 ? (tblData[idx]._ref || tblData[idx]._id) : null;
            if (idx > -1) {
                const data = tblData[idx];
                // update record(s)
                // also handle $exp updates
                const lastestRecord = QueryTaskPerformer.extend(true, data._data || data, item._data || item);
                tblData[idx] = lastestRecord;
                _ret.update.data.push(lastestRecord);
                _ret.update.refs.push(refId)
                accum.push(lastestRecord);
            }

            return accum;
        };

        /**
         * 
         * @param {*} accum 
         * @param {*} item 
         * @returns 
         */
        const pushInsert = (accum, item) => {
            const refId = item._ref || item._id;
            if (refId && !exisitingRefs.includes(refId)) {
                tblData.push(item);
                accum.push(item);
            }

            _ret.insert.data.push(item._data || item);
            _ret.insert.refs.push(refId || null);
            return accum;
        };

        const taskHandler = Object.create({
            update: () => records.update.reduce(pushUpdate, []),
            delete: () => {
                records.delete.forEach(key => {
                    const index = exisitingRefs.indexOf(key);
                    if (index > -1) {
                        exisitingRefs.splice(index, 1);
                        const item = tblData.splice(index, 1);
                        _ret['delete'].data.push(item[0]);
                    }
                });

                _ret['delete'].refs = records.delete
                return records.delete;
            },
            insert: () => records.insert.reduce(pushInsert, []),
            insertReplace: () => records.insertReplace.reduce((accum, item) => {
                if (findIndex(item) > -1)
                    accum = pushUpdate(accum, item);
                else
                    accum = pushInsert(accum, item);

                return accum;
            }, []),
            // a dependent table's full key list: local rows the caller's query no longer returns are removed
            retain: () => {
                const keep = new Set(records.retain);
                const removed = [];
                for (let i = tblData.length - 1; i >= 0; i--) {
                    const refId = tblData[i]._ref || tblData[i]._id;
                    if (!refId || keep.has(refId)) continue;
                    _ret.delete.data.push(tblData.splice(i, 1)[0]);
                    _ret.delete.refs.push(refId);
                    removed.push(refId);
                }
                return removed;
            }
        });

        return new Promise((resolve, reject) => {
            if (canUpdate && types.length) {
                for (const type of types) {
                    if (records[type] && records[type].length) {
                        const eventValue = taskHandler[type]();
                        // storage adapters know insert, update and delete; a pruned row is a delete
                        privateApi.storageFacade.broadcast(db, type === 'retain' ? 'delete' : type, [tbl, eventValue, false]);
                    }
                }
            }

            resolve(copy(_ret, true));
        });
    };

    /**
     * 
     * @param {*} dbName 
     * @param {*} options: {tbl, path, method}
     * @returns 
     */
    // open({ auth: { appKey, token(org, app) } }): pick the Authorization header from the route's AUTH_TYPE
    static resolveAuthorization(resolver, requestState, withClient, org, app) {
        const auth = resolver.auth;
        const type = Number(requestState.AUTH_TYPE) || 0;
        // keep withClient's own key, ours would target this app instead
        if (!auth || (withClient && (!type || (type != 1 && withClient.appKey)))) return null;
        const access = (type > 0 && auth.token) ? auth.token(org, app) : null;
        const bearer = access && (access.bearer || access.accessToken);
        // AUTH_TYPE 2 accepts appKey or token: use appKey once the token has expired
        if (bearer && !(type == 2 && this.isTokenExpired(access, bearer))) return `Bearer ${bearer}`;
        return `Basic ${(withClient && withClient.appKey) || auth.appKey}`;
    }

    static isTokenExpired(access, bearer) {
        let expiresAt = access.expires_at;
        if (!expiresAt) {
            try {
                const exp = JSON.parse(Base64Fn.decode(bearer.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).exp;
                expiresAt = exp ? exp * 1000 : 0;
            } catch (e) {
                return false;
            }
        }
        return !!expiresAt && expiresAt <= Date.now();
    }

    static buildHttpRequestOptions(dbName, reqOptions) {
        let options = { isErrorState: true };
        const resolver = this.getActiveDB(dbName).get(constants.RESOLVERS).get();
        const buildHeaders = (tbl) => {
            const org = reqOptions.withClient?.organisation || resolver.organisation;
            const app = reqOptions.withClient?.application || dbName;
            const headers = {
                Authorization: this.resolveAuthorization(resolver, requestState, reqOptions.withClient, org, app) || ((reqOptions.withClient && reqOptions.withClient.appKey) ? `Basic ${reqOptions.withClient.appKey}` : "Bearer *"),
                'X-REQ-OPTS': Base64Fn.encode(
                    `${org}:${app}:${tbl}:${(Math.floor(+new Date / 1000) * 1000)}:${resolver.nonce || ''}`
                )
            };

            /**
             * set X-CSRF-TOKEN
             * only when defined
             */
            const cToken = $cookie('X-CSRF-TOKEN');
            if (cToken) {
                headers['X-CSRF-TOKEN'] = cToken;
            }

            return headers;
        };


        // requestState can either be a STRING or OBJECT { URL:STRING, tbl:String, AUTH_TYPE:Boolean}
        const requestState = resolver.requestMapping.get(reqOptions.path, reqOptions.method);
        if (requestState) {
            let tbl = reqOptions.tbl || requestState.tbl;
            const cache = reqOptions.cache || requestState.CACHE || null;
            if (isarray(tbl)) tbl = JSON.stringify(tbl);
            // configure request options
            options = AjaxSetup.getOptions({
                url: `${(reqOptions.URL || resolver.serviceHost || '')}${reqOptions.path}`,
                $appName: dbName,
                type: (requestState.METHOD || 'GET').toLowerCase(),
                dataType: 'json',
                headers: buildHeaders(tbl || ''),
                requestState: requestState,
                cache: cache,
                data: reqOptions.data,
                withClient: reqOptions.withClient,
                responseType: reqOptions.responseType
            });


            //initialize our network interceptor
            if (resolver.interceptor) {
                resolver.interceptor(options, requestState);
            }
        }

        return options;
    };

    /**
     * 
     * @param {*} name 
     * @param {*} tblName 
     * @param {*} updateFn 
     * @param {*} lastSynced 
     */
    static updateDB(name, tblName, updateFn, lastSynced) {
        var openedDb = privateApi.getActiveDB(name);
        //put the data to DB
        if (openedDb) {
            //update the table lastModified
            var table = privateApi.getTable(name, tblName);
            if (table) {
                var ret = {
                    lastModified: +new Date,
                    _hash: table._hash,
                    _previousHash: table._previousHash
                };

                if (isfunction(updateFn)) {
                    updateFn.apply(updateFn, [ret]);
                }

                privateApi.storageFacade.broadcast(name, DB_EVENT_NAMES.UPDATE_TABLE, [tblName, ret]);
            }

            /**
             * update Database resource
             */
            var resourceManager = openedDb.get(constants.RESOURCEMANAGER);
            var dbRef = resourceManager.getResource();
            if (dbRef) {
                if (table) {
                    // new synced table
                    if (!dbRef.resourceManager[tblName]) {
                        resourceManager.addTableToResource(tblName, {
                            lastModified: table.lastModified,
                            _hash: table._hash,
                            created: table.created || +new Date
                        });
                    }
                }
                /**
                 * set last sync date for table
                 */
                if (dbRef.resourceManager && dbRef.resourceManager.hasOwnProperty(tblName)) {
                    dbRef.resourceManager[tblName].lastSyncedDate = lastSynced || dbRef.resourceManager[tblName].lastSyncedDate || null;
                }
                dbRef.lastUpdated = +new Date;
                dbRef.lastSyncedDate = lastSynced || dbRef.lastSyncedDate;
                //update
                resourceManager.setResource(dbRef);
            }
        }
    };

    /**
     * 
     * @param {*} ref 
     * @param {*} obj 
     */
    static updateDeletedRecord(ref, obj) {
        var checker = privateApi.storageFacade.get(privateApi.storeMapping.delRecordName);
        var resolvers = privateApi.getActiveDB(obj.db).get(constants.RESOLVERS);
        if (checker && checker[obj.db]) {
            resolvers.register('deletedRecords', checker[obj.db]);
        } else {
            checker = {};
            checker[obj.db] = {};
        }
        //Update the resource control
        //only when its table
        var delRecords = resolvers.getResolvers('deletedRecords');
        var refActions = {
            table: function () {
                delRecords[ref][obj.name] = obj._hash || GUID();
                if (delRecords['rename'][obj.name]) {
                    delete delRecords['rename'][obj.name];
                }
            },
            rename: function () {
                delRecords[ref][obj.oldName] = obj.newName;
            },
            database: function () {
                delRecords[ref][obj.db] = {
                    hash: obj._hash || GUID(),
                    time: +new Date
                };
            }
        };

        (refActions[ref] || function () { })();
        //extend the delete Object
        //with the current deleteResolver
        checker[obj.db] = delRecords;
        privateApi.storageFacade.set(privateApi.storeMapping.delRecordName, checker);
    }

    /**
     * @method ProcessRequest
     * @param {*} request
     * @param {*} resolvedTable 
     * @param {*} appName 
     */
    static processRequest(request, resolvedTable, appName, updateDB) {
        //perform JSON Task
        return privateApi.$http(request)
            .then(res => {
                if (resolvedTable) {
                    //empty our local recordResolver
                    privateApi.getActiveDB(appName)
                        .get(constants.RECORDRESOLVERS)
                        .isResolved(resolvedTable, res._hash);

                    // TODO: Check if we have to update during syncState
                    if (updateDB) {
                        // privateApi.updateDB(appName, resolvedTable);
                    }
                }

                return res;
            });
    }

    /**
     * 
     * @param {*} table 
     * @param {*} type 
     * @param {*} refs 
     */
    static rollBack(table, type, refs) {
        if (table && type && refs) {
            var resolvers = privateApi.getActiveDB(dbName).get(constants.RECORDRESOLVERS);
            resolvers.rollBack(table, type, refs);
        }
    }

    /**
     * 
     * @param {*} appName 
     * @param {*} tbl 
     * @param {*} type 
     * @param {*} data 
     * @returns 
     */
    static autoSync(appName, tbl, type, data) {
        const ignoreSync = privateApi.getConfigData('ignoreSync', appName);
        if (!inarray(tbl, (ignoreSync || []))) {
            const recordResolver = privateApi.getActiveDB(appName).get(constants.RECORDRESOLVERS);
            const handleResult = res => {
                recordResolver
                    .isResolved(tbl, res._hash)
                    .handleFailedRecords(tbl, (res && res.failed));
                return res;
            };

            //process the request
            //Synchronize PUT STATE
            if (!data && type) {
                const dataToSync = recordResolver.get(tbl);
                data = dataToSync.data;
            }

            // make sure there is data to push
            const haveDataToProcess = Object.keys(data).some(key => (data[key].length > 0));
            if (haveDataToProcess) {
                const requestParams = privateApi.buildHttpRequestOptions(appName, { tbl, path: '/database/push' });
                requestParams.data = data;
                return privateApi.$http(requestParams)
                    .then(handleResult);
            }
        }

        return Promise.resolve({ message: 'Nothing to sync' });
    };

    /**
     * 
     * @param {*} options 
     */
    static $http = (function () {
        let userDefinedAjaxChecked = false;
        let userDefinedAjax = null;
        return function (options) {
            // one time  check for user custom ajax
            if (!userDefinedAjaxChecked) {
                userDefinedAjaxChecked = true;
                userDefinedAjax = privateApi.getConfigData('$ajax', options.$appName);
            }

            // use userDefined Ajax if configured
            if (userDefinedAjax) {
                return userDefinedAjax(options);
            }

            return AjaxSetup.request(options);
        };
    })();
}