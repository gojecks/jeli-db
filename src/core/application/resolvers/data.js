/**
 * 
 * @param {*} name 
 */
class CoreDataResolver {
    constructor(name) {
        this.name = name;
        this._records = {};
        if (name) {
            var lStorage = privateApi.storageFacade.get(privateApi.storeMapping.pendingSync, name);
            if (lStorage) {
                for (var key in lStorage) {
                    this._records[key] = lStorage[key];
                }
            }
        }
    }

    get records() {
        return this._records;
    }

    has(tableName) {
        return this._records.hasOwnProperty(tableName);
    }

    tableRecordHolder() {
        return ({
            delete: {},
            update: {},
            insert: {}
        });
    };

    /**
     * 
     * @param {*} tbl 
     * @param {*} type 
     * @param {*} refs 
     */
    setData(tbl, type, refs) {
        if (!this._records.hasOwnProperty(tbl)) {
            //set the record
            this._records[tbl] = { data: this.tableRecordHolder(), columns: {} };
        }

        var taskHandler = {
            insert: () => {
                refs.forEach(ref => {
                    this._records[tbl].data.insert[ref] = true;
                });
            },
            update: () => {
                refs.forEach(ref => {
                    if (!this._records[tbl].data.insert[ref[0]]) {
                        this._records[tbl].data.update[ref[0]] = ref[1];
                    }
                });
            },
            delete: () => {
                refs.forEach(ref => {
                    delete this._records[tbl].data['insert'][ref];
                    delete this._records[tbl].data['update'][ref];
                    this._records[tbl].data.delete[ref] = true;
                });
            }
        };

        if (refs.length) {
            taskHandler[type]();
            privateApi.storageFacade.set(privateApi.storeMapping.pendingSync, this._records, this.name);
        }
    }

    /**
     * 
     * @param {*} data 
     * @param {*} type 
     */
    setColumns(data, type) {
        if (data.length) {
            //push the data to the list
            this._records[tbl].columns[type].push.apply(this._records[tbl].columns[type], data);
            privateApi.storageFacade.set(privateApi.storeMapping.pendingSync, this._records, this.name);
        }
    }

    /**
     * 
     * @param {*} tbl 
     * @returns 
     */
    get(tbl) {
        if (this.has(tbl)) {
            return this.resolveSyncData(tbl);
        }

        return { data: this.tableRecordHolder(), columns: this.tableRecordHolder() };
    };

    getAllPending(ignoreTables) {
        return Object.values(this.getAllPendingWithTables(ignoreTables));
    };

    getAllPendingWithTables(ignoreTables) {
        ignoreTables = ignoreTables || [];
        return Object.keys(this._records).reduce((accum, tblName) => {
            if (!inarray(tblName, ignoreTables)) {
                var transactions = this.resolveSyncData(tblName);
                if (Object.keys(transactions).length) {
                    accum[tblName] = transactions;
                }
            }

            return accum;
        }, {});
    }
    /**
     * forgets pending writes for these refs, so a row that will never be pushed (e.g. a message the member
     * deleted after it failed to send) does not ride along with the next sync
     * @param {*} tbl
     * @param {*} refs
     */
    discard(tbl, refs) {
        const pending = this._records[tbl];
        if (!pending || !pending.data || !refs || !refs.length) return this;
        refs.forEach(ref => ['insert', 'update', 'delete'].forEach(type => {
            if (pending.data[type]) delete pending.data[type][ref];
        }));
        privateApi.storageFacade.set(privateApi.storeMapping.pendingSync, this._records, this.name);
        return this;
    }

    /**
     *
     * @param {*} tbl
     * @param {*} checksum
     */
    isResolved(tbl, checksum) {
        let lStorage;
        if (this._records[tbl]) {
            delete this._records[tbl];
            lStorage = privateApi.storageFacade.get(privateApi.storeMapping.pendingSync, this.name);
            if (lStorage) {
                //delete from localStorage
                delete lStorage[tbl];
                privateApi.storageFacade.set(privateApi.storeMapping.pendingSync, lStorage, this.name);
            }
        }

        if (checksum) {
            privateApi.updateDB(this.name, tbl, function (table) {
                table._previousHash = table._hash;
                table._hash = checksum;
            });
        }

        return this;
    };

    destroy() {
        if (isemptyobject(this._records)) {
            this._records = {};
            privateApi.storageFacade.remove(privateApi.storeMapping.pendingSync);
        }
    };

    rename(newName) {
        privateApi.storageFacade.set(privateApi.getDataResolverName(newName), this._records, this.name);
        privateApi.storageFacade.remove(privateApi.storeMapping.pendingSync);
    };

    /**
     * 
     * @param {*} tbl 
     */
    resolveSyncData(tbl) {
        const syncData = {
            data: {}
        };

        const tableData = privateApi.getTableData(this.name, tbl);
        const syncRecords = this._records[tbl];

        /**
         * user specifies the type and ref to resolve
         * type : @types
         * ref : @ref DATA || COLUMN
         */

        for (const type in syncRecords.data) {
            const refs = Object.keys(syncRecords.data[type]);
            if (!refs.length) continue;
            // map data
            switch (type) {
                case ('delete'):
                    syncData.data[type] = refs;
                    break;
                case ('update'):
                    syncData.data[type] = refs.map(_id => Object.assign({ _id }, (syncRecords.data[type][_id])));
                    break;
                case ('insert'):
                    syncData.data[type] = privateApi.getDataByRefs(tableData, refs);
                    break;
            }
        }

        return syncData;
    };

    /**
     * 
     * @param {*} failedRecords 
     */
    handleFailedRecords(tbl, failedRecords) {
        const syncRecords = this._records[tbl];
        const actions = {
            insert: () => {
                const tableData = privateApi.getTableData(this.name, tbl);
                const records = privateApi.getDataByRefs(tableData, failedRecords.insert.map(item => item.ref));
                const newRefs = [];
                records.forEach((record, i) => {
                    if (!syncRecords || !syncRecords.data) return;
                    const item = failedRecords.insert[i];
                    if (item.exists[0]) {
                        // generate a new GUID
                        record._id = GUID();
                        // push refs to update
                        newRefs.push([item._id, record._id]);
                        syncRecords.data.insert[record._id] = true;
                    }

                    delete syncRecords.data.insert[item._id];
                });
                console.log('new Ref Mapping:', newRefs);
            },
            update: () => {
                // remove the missing refs from DB since it doesn't exist
                const tableData = privateApi.getTableData(this.name, tbl);
                let toRemove = 0;
                for (var i = 0; i < tableData.length; i++) {
                    if (failedRecords.update.includes(tableData[i]._id)) {
                        toRemove++;
                        tableData.splice(i, 1);
                        i--;
                    }

                    // break away from loop
                    if (toRemove == failedRecords.update.length) {
                        break;
                    }

                }
                privateApi.storageFacade.broadcast(this.name, DB_EVENT_NAMES.TRANSACTION_DELETE, [tbl, failedRecords.update]);
            },
            delete: () => {
                if (syncRecords && syncRecords.data) {
                    for (const ref of failedRecords.delete) {
                        delete syncRecords.data.delete[ref];
                    }
                }
            }
        };

        // update the storage
        Object.keys(failedRecords || {}).forEach(type => {
            if (actions[type] && failedRecords[type].length) {
                actions[type]();
            }
        });

        privateApi.storageFacade.set(
            privateApi.storeMapping.pendingSync,
            this._records,
            this.name
        );
    }
}