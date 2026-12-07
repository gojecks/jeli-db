/** @jeli/db/dist/adapters/flat-file: register with jdb.storageAdapter.add('flatfile', FlatFileAdapter) before open(). */
declare class FlatFileAdapter {
    constructor(config: { type: string; name: string; location?: string; key?: string; folderPath?: string; [key: string]: any }, storageUtils: any, callback: () => void);
}

export = FlatFileAdapter;
export as namespace FlatFileAdapter;
