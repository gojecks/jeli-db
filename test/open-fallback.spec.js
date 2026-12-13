const assert = require('assert');
const vm = require('vm');
const fs = require('fs');
const path = require('path');

const source = fs.readFileSync(path.join(__dirname, '../src/core/core.js'), 'utf8');
const blockedKind = vm.runInNewContext('(' + source.match(/function blockedKind\(err\) \{[\s\S]*?\n    \}/)[0] + ')');

describe('opening when the server cannot serve the schema', () => {
    it('a server without a database still lets the app open', () => {
        const err = { message: '[AJAXErrorMode]: Failed to initialize DB, database_connection_required', netData: { status: 503 } };
        assert.strictEqual(blockedKind(err), 'database');
    });

    it('CORS and origin refusals keep their kinds', () => {
        assert.strictEqual(blockedKind({ netData: { status: 0 } }), 'network');
        assert.strictEqual(blockedKind({ netData: { status: 403, type: 'jOriginException' } }), 'origin');
    });

    it('any other failure still rejects the open', () => {
        assert.strictEqual(blockedKind({ message: 'Failed to initialize DB', netData: { status: 503 } }), null);
        assert.strictEqual(blockedKind({ message: 'database_connection_required', netData: { status: 500 } }), null);
    });
});
