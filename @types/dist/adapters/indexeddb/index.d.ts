/** @jeli/db/dist/adapters/indexeddb: register with jdb.storageAdapter.add('indexeddb', IndexedDBAdapter) before open(). */
declare class IndexedDBAdapter {
    constructor(config: { type: string; name: string; location?: string; key?: string; folderPath?: string; [key: string]: any }, storageUtils: any, callback: () => void);
}

export = IndexedDBAdapter;
export as namespace IndexedDBAdapter;
