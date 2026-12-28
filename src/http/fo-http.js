// request/response interceptors shared by every FoHttp request
class HttpInterceptors {
    static registry = new Map();

    static add(type, fn) {
        if (!this.registry.has(type)) this.registry.set(type, []);
        this.registry.get(type).push(fn);
        return this;
    }

    static run(type, options) {
        if (this.registry.has(type)) {
            this.registry.get(type).forEach(interceptor => interceptor(options));
        }
        return options;
    }
}

// HTTP transport for the FrontendOnly API; apps configure it through FoHttp.client()
class FoHttp {
    static get API() { return ApiMapper; }
    static interceptors = HttpInterceptors;

    static resolveAuthorization(auth, route, withClient, org, app) {
        const type = Number(route.AUTH_TYPE) || 0;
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

    // request options for a mapped route; { isErrorState: true } when the route is not mapped
    static build(ctx, req) {
        const route = ctx.routes ? ctx.routes.get(req.path, req.method) : ApiMapper.find(req.path, null, req.method);
        if (!route) return { isErrorState: true };

        const withClient = req.withClient;
        const org = (withClient && withClient.organisation) || ctx.organisation;
        const app = (withClient && withClient.application) || ctx.appName;
        let tbl = req.tbl || route.tbl || '';
        if (isarray(tbl)) tbl = JSON.stringify(tbl);
        const headers = {
            Authorization: this.resolveAuthorization(ctx.auth, route, withClient, org, app) || ((withClient && withClient.appKey) ? `Basic ${withClient.appKey}` : "Bearer *"),
            'X-REQ-OPTS': Base64Fn.encode(`${org}:${app}:${tbl}:${(Math.floor(+new Date / 1000) * 1000)}:${ctx.nonce || ''}`)
        };
        const cToken = $cookie('X-CSRF-TOKEN');
        if (cToken) headers['X-CSRF-TOKEN'] = cToken;

        const options = AjaxSetup.getOptions({
            url: `${(req.URL || ctx.serviceHost || '')}${req.path}`,
            $appName: ctx.appName,
            type: (route.METHOD || 'GET').toLowerCase(),
            dataType: 'json',
            headers,
            requestState: route,
            cache: req.cache || route.CACHE || null,
            data: req.data,
            withClient,
            responseType: req.responseType
        });
        if (typeof FormData !== 'undefined' && req.data instanceof FormData) {
            options.contentType = false;
            options.processData = false;
        }
        if (ctx.interceptor) ctx.interceptor(options, route);
        return options;
    }

    static send(options, ctx) {
        return (ctx && ctx.ajax) ? ctx.ajax(options) : AjaxSetup.request(options);
    }

    static request(ctx, req) {
        const options = this.build(ctx, req);
        if (options.isErrorState) {
            const route = `${(req.method || 'GET').toUpperCase()} ${req.path}`;
            return Promise.reject({ message: `Invalid or missing api: ${route}`, code: 'API_NOT_MAPPED', route });
        }
        return this.send(options, ctx);
    }

    // a client holds the server settings; pass it to open({ http }) or use it on its own
    static client(config) {
        return new FoHttpClient(config || {});
    }
}

class FoHttpClient {
    constructor(config) {
        Object.assign(this, { appName: null, serviceHost: null, organisation: '_', auth: null, interceptor: null, ajax: null, nonce: null }, config);
        this.routes = config.routes || RequestMapping.createInstance(this.appName);
    }

    build(req) {
        const options = FoHttp.build(this, req);
        // $http sends through the client that built the options
        if (!options.isErrorState) Object.defineProperty(options, '$client', { value: this });
        return options;
    }

    send(options) {
        return FoHttp.send(options, this);
    }

    request(req) {
        return FoHttp.request(this, isstring(req) ? { path: req } : req);
    }

    loadRoutes() {
        return this.routes.load(this);
    }
}
