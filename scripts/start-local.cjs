const path = require('node:path');
const Module = require('node:module');

const distRoot = path.resolve(__dirname, '..', 'dist');
const origResolve = Module._resolveFilename;

Module._resolveFilename = function (request, parent, isMain, options) {
  if (request === '@lark-apaas/fullstack-nestjs-core') {
    return origResolve.call(this, path.join(distRoot, 'local-runtime', 'server-core', 'index.js'), parent, isMain, options);
  }
  if (request.startsWith('@server/')) {
    return origResolve.call(this, path.join(distRoot, 'server', request.slice('@server/'.length)), parent, isMain, options);
  }
  if (request.startsWith('@shared/')) {
    return origResolve.call(this, path.join(distRoot, 'shared', request.slice('@shared/'.length)), parent, isMain, options);
  }
  return origResolve.call(this, request, parent, isMain, options);
};

require(path.join(distRoot, 'server', 'main.js'));
