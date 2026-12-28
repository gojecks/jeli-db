const assert = require('assert');
const vm = require('vm');
const fs = require('fs');
const path = require('path');

const source = fs.readFileSync(path.join(__dirname, '../src/core/application/database/index.js'), 'utf8');
const classSource = source.slice(0, source.indexOf('\n}\n') + 3);

function load(buildResult) {
    const errors = [];
    const sandbox = {
        isobject: v => v !== null && typeof v === 'object',
        privateApi: { buildHttpRequestOptions: () => buildResult, $http: () => Promise.resolve({ result: 'ok' }) },
        dbSuccessPromiseObject: (type, res) => res,
        console: { error: msg => errors.push(msg), log() { } },
        Promise, FormData: class { }
    };
    vm.runInNewContext(classSource + '\nthis.BaseInstance = BaseInstance;', sandbox);
    return { instance: new sandbox.BaseInstance(), errors };
}

describe('api() with a route missing from the api mapping', () => {
    it('rejects with the route and a code, and logs an error', async () => {
        const { instance, errors } = load({ isErrorState: true });
        const err = await instance.api({ path: '/v2/deployments/env/remove', method: 'post' }).then(() => null, e => e);
        assert.strictEqual(err.code, 'API_NOT_MAPPED');
        assert.strictEqual(err.route, 'POST /v2/deployments/env/remove');
        assert.ok(err.message);
        assert.deepStrictEqual(errors, ['Invalid or missing api: POST /v2/deployments/env/remove (not in the app\'s api mapping)']);
    });

    it('defaults to GET for the string form', async () => {
        const { instance } = load({ isErrorState: true });
        const err = await instance.api('/v2/x').then(() => null, e => e);
        assert.strictEqual(err.route, 'GET /v2/x');
    });

    it('a mapped route still resolves', async () => {
        const { instance, errors } = load({ url: '/v2/x' });
        assert.deepStrictEqual(await instance.api('/v2/x'), { result: 'ok' });
        assert.strictEqual(errors.length, 0);
    });

    it('says so when the DB has no http client', async () => {
        const { instance, errors } = load({ isErrorState: 'no http client' });
        const err = await instance.api('/v2/x').then(() => null, e => e);
        assert.strictEqual(err.code, 'NO_HTTP_CLIENT');
        assert.strictEqual(err.message, 'no http client');
        assert.deepStrictEqual(errors, []);
    });
});
