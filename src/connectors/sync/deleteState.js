
class DeleteSyncState {
     static mainProcess(appName, deleteRecords, serverResource) {
        let api = '/database/table/drop';
        let data = deleteRecords.table;
        let message = `Droping ${JSON.stringify(Object.keys(data))} Tables from the server`;
        let taskName = "table";
        //check if database was remove from client
        if (deleteRecords.database[appName]) {
            api = '/database/drop';
            data = deleteRecords.database;
            message = `Droping ${appName} Application from the server`;
            taskName = "database";
        }


        /**
         * Process renamed Tables before deleting
         */
        const _renamedTables = Object.keys(deleteRecords.rename);
        if ((taskName == 'table') && _renamedTables.length) {
            syncHelper.setMessage(`Renaming Tables(${JSON.stringify(_renamedTables)}) on the server`);
            request('/database/table/rename', { renamed: deleteRecords.rename })
                .then(res => {
                    DeleteSyncState.cleanUp(appName, deleteRecords, 'rename', res);
                    mainRequest()
                }, res => DeleteSyncState.fail(appName, res));
            return;
        }

        /**
         * 
         * @param {*} path 
         * @param {*} ref 
         * @param {*} data 
         */
        function request(path, data) {
            return syncHelper.request(appName, path, null, data);
        }

        function mainRequest() {
            if (!Object.keys(data).length) {
                return DeleteSyncState.done(appName, deleteRecords, serverResource, taskName);
            }
            //set message to our console
            syncHelper.setMessage(message);
            request(api, { remove: data }).then(
                res => DeleteSyncState.done(appName, deleteRecords, serverResource,  taskName, res), 
                res => DeleteSyncState.fail(appName, res));
        }

        mainRequest();
    }

    static cleanUp(appName, deleteRecords, task, res) {
        const coreApi = DatabaseSyncConnector.coreApi;
        const delRecordName = coreApi.storeMapping.delRecordName;
        const delRecordManager = coreApi.storageFacade.get(delRecordName, appName) || {};
        const stored = (delRecordManager[appName] || {})[task] || {};
        const resData = (res && (res.renamed || res.removed)) || {};
        const totalTask = Object.keys(deleteRecords[task] || {});
        let processed = 0;
        totalTask.forEach(taskName => {
            const result = resData[taskName];
            if (result && 'object' !== typeof result) {
                delete stored[taskName];
                processed++;
            } else {
                syncHelper.setMessage((result && result.message) || `Unable to remove ${task} (${taskName}) from the server`);
            }
        });

        const isDataBaseTask = ('database' == task) && !!resData[appName];
        if (isDataBaseTask && processed == totalTask.length) {
            delete delRecordManager[appName];
        }

        coreApi.storageFacade.set(delRecordName, delRecordManager, appName);
        if (processed == totalTask.length) {
            if (isDataBaseTask) {
                coreApi.closeDB(appName, true);
            } else {
                coreApi.getActiveDB(appName)
                    .get(coreApi.constants.RESOLVERS)
                    .deleteManager(appName)
                    .reset();
            }
        }
    }

    static done(appName, deleteRecords, serverResource, taskName, res) {
        if (res) {
            this.cleanUp(appName, deleteRecords, taskName, res);
        }

        if (taskName != 'database') {
            startSyncState(appName, serverResource, DatabaseSyncConnector.coreApi.getActiveDB(appName));
        } else {
            syncHelper.finalizeProcess(appName);
        }
    }

    static fail(appName, res) {
        if (res.data && res.data.removed) {
            for (let tblName in res.data.removed) {
                syncHelper.setMessage(res.data.removed[tblName].message || "Unable to perform requested action.");
            }
        }
        syncHelper.setMessage('Failed to synchronize, please try again');
        syncHelper.killState(appName);
    }
}