const assert = require('assert');
const vm = require('vm');
const fs = require('fs');
const path = require('path');

const source = fs.readFileSync(path.join(__dirname, '../src/http/routes.js'), 'utf8');

function load() {
    const sandbox = {
        isarray: Array.isArray,
        isobject: v => v !== null && typeof v === 'object',
        isequal: (a, b) => a === b,
        copy: v => JSON.parse(JSON.stringify(v))
    };
    vm.runInNewContext(source + '\nthis.RequestMapping = RequestMapping; this.ApiMapper = ApiMapper;', sandbox);
    return sandbox;
}

describe('api mapping method match', () => {
    it('finds a route whatever the case of the method', () => {
        const { RequestMapping } = load();
        const mapping = RequestMapping.createInstance('app').set({ URL: '/admin/coins/reverse', METHOD: 'post' });
        assert.ok(mapping.get('/admin/coins/reverse', 'POST'));
        assert.ok(mapping.get('/admin/coins/reverse', 'post'));
        assert.strictEqual(mapping.get('/admin/coins/reverse', 'GET'), undefined);
    });

    it('core routes match a lower-case method too', () => {
        const { ApiMapper } = load();
        ApiMapper.set({ URL: '/v2/x', METHOD: 'POST' });
        assert.ok(ApiMapper.find('/v2/x', null, 'post'));
    });

    it('set() updates a route given in another case instead of adding it twice', () => {
        const { RequestMapping } = load();
        const mapping = RequestMapping.createInstance('app').set({ URL: '/a', METHOD: 'post', v: 1 }).set({ URL: '/a', METHOD: 'POST', v: 2 });
        assert.strictEqual(mapping.getAllCustomApis().length, 1);
        assert.strictEqual(mapping.getAllCustomApis()[0].v, 2);
    });
});
