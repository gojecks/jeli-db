/** @jeli/db/dist/connectors/sync: jdb.connectors.register('sync-connector', DatabaseSyncConnector) */
declare class DatabaseSyncConnector {
    constructor(config: { name: string; version: number; [key: string]: any }, isExistingDB?: boolean);
    printLog(): void;
    processEntity(handler?: { onSuccess?(value: any): void; onError?(reason: any): void }): void;
    Entity(tables?: string | string[]): {
        configSync(config?: any, forceSync?: boolean, allowDataSyncing?: boolean): {
            processEntity(handler?: { onSuccess?(value: any): void; onError?(reason: any): void }): void;
        };
    };
}

export = DatabaseSyncConnector;
export as namespace DatabaseSyncConnector;
