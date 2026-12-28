/** @jeli/db/dist/http: FoHttp, the FrontendOnly API client; the DB uses it through open({ http }) */
import jdb = require('../@types/index');

declare const FoHttp: {
    /** Platform routes shared by every client; each client adds its own from /functions. */
    API: jdb.ApiMapping;
    /** Run on every request and response sent through the internal XHR. */
    interceptors: { add(type: 'request' | 'response' | string, fn: (options: any) => any): any };
    client(config: jdb.HttpClientConfig): jdb.HttpClient;
};

declare namespace FoHttp {
    type ClientConfig = jdb.HttpClientConfig;
    type Client = jdb.HttpClient;
}

export = FoHttp;
export as namespace FoHttp;
