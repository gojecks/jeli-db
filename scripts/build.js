#!/usr/bin/env node
// Builds dist/: each bundle joins its source files in a UMD wrapper; jdb.js is also minified with a source map.
const fs = require('fs');
const path = require('path');
const UglifyJS = require('uglify-js');

const root = path.join(__dirname, '..');
const pkg = require('../package.json');

const bundles = [
    { dest: 'jdb.js', global: 'jdb', ret: 'Database', src: ['src/utils/**/*.js', 'src/core/**/*.js', 'src/plugins/**/*.js', 'src/storage/**/*.js'] },
    { dest: 'http.js', global: 'FoHttp', ret: 'FoHttp', src: ['src/utils/common.js', 'src/utils/serializer.js', 'src/utils/b64.js', 'src/core/helpers/promise.core.js', 'src/http/*.js'] },
    { dest: 'connectors/realtime.js', global: 'RealTimeConnector', ret: 'RealtimeConnector', src: ['src/connectors/realtime/*.js'] },
    { dest: 'connectors/scheduler.js', global: 'SchedulerConnector', ret: 'Scheduler', src: ['src/connectors/schedulers/*.js'] },
    { dest: 'connectors/sync.js', global: 'DatabaseSyncConnector', ret: 'DatabaseSyncConnector', src: ['src/connectors/sync/*.js'] },
    { dest: 'services/users.js', global: 'UserService', ret: 'UserService', src: ['src/core/helpers/common.core.js', 'src/services/users/**/*.js'] },
    { dest: 'services/sessions.js', global: 'SessionService', ret: 'SessionService', src: ['src/services/sessions/*.js'] },
    { dest: 'adapters/sql/index.js', global: 'sqlAdapter', ret: 'SqlAdapter', src: ['packages/sql-adapter/src/*.js', 'packages/sql-adapter/index.js'] },
    { dest: 'adapters/indexeddb/index.js', global: 'IndexedDBAdapter', ret: 'IndexedDBAdapter', src: ['packages/indexeddb-adapter/*.js'] },
    { dest: 'adapters/flat-file/index.js', global: 'FlatFileAdapter', ret: 'FlatFileAdapter', src: ['packages/flat-file-adapter/*.js'] }
];

// file order matters (classes are not hoisted): alphabetical within each pattern, patterns in the order listed
function expand(patterns) {
    const files = [];
    for (const pattern of patterns) {
        for (const file of fs.globSync(pattern, { cwd: root }).sort((a, b) => a.localeCompare(b, 'en'))) {
            if (!files.includes(file)) files.push(file);
        }
    }
    if (!files.length) throw new Error('no files match ' + patterns.join(', '));
    return files;
}

const umd = name => "(function (root, factory) { if (typeof define === 'function' && define.amd) { define([], factory); } else if (typeof module === 'object' && module.exports) { module.exports = factory(); } else { root." + name + " = factory(); } }(typeof self !== 'undefined' ? self : this, function () {";

const dist = path.join(root, 'dist');
fs.rmSync(dist, { recursive: true, force: true });

for (const bundle of bundles) {
    const body = expand(bundle.src).map(file => fs.readFileSync(path.join(root, file), 'utf8')).join('\n\n');
    const out = path.join(dist, bundle.dest);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, umd(bundle.global) + body + '\n\nreturn ' + bundle.ret + '; \n\n}))');
}

// bundle declarations live in @types/dist and sit next to each bundle so deep imports are typed
for (const file of fs.globSync('**/*.d.ts', { cwd: path.join(root, '@types/dist') })) {
    fs.copyFileSync(path.join(root, '@types/dist', file), path.join(dist, file));
}

const license = `
/**
@license jEliDB
Author : Gojecks Joseph
MIT License 

Copyright (c) [2016] [${pkg.name}]

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
Version ${pkg.version}
**/
`;
const minified = UglifyJS.minify({ 'jdb.js': fs.readFileSync(path.join(dist, 'jdb.js'), 'utf8') }, {
    output: { preamble: license },
    sourceMap: { filename: 'jdb.min.js', url: 'jdb.min.js.map' }
});
if (minified.error) throw minified.error;
fs.writeFileSync(path.join(dist, 'jdb.min.js'), minified.code);
fs.writeFileSync(path.join(dist, 'jdb.min.js.map'), minified.map);

console.log('built dist/ (' + bundles.length + ' bundles + jdb.min.js)');
