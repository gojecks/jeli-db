/** @jeli/db/dist/adapters/sql: register with jdb.storageAdapter.add('sql', SqlAdapter) before open(). */
declare class SqlAdapter {
    constructor(config: { type: string; name: string; location?: string; key?: string; folderPath?: string; [key: string]: any }, storageUtils: any, callback: () => void);
}

export = SqlAdapter;
export as namespace sqlAdapter;
