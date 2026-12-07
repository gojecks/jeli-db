/** @jeli/db/dist/services/sessions: pass a request function such as db.api */
declare class SessionService {
    constructor(fetchApi: SessionService.FetchApi);
    createSession(definition: Record<string, any>): SessionService.SessionApi;
}

declare namespace SessionService {
    type FetchApi = (path: any, data?: any) => Promise<any>;

    interface SessionApi {
        definition: Record<string, any>;
        check(): Promise<any>;
        get(): Promise<any>;
        put(data: any): Promise<any>;
        destroy(): Promise<any>;
    }
}

export = SessionService;
export as namespace SessionService;
