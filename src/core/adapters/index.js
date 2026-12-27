'use strict';
const web = require('./web');
const native = require('./native');

const registry = new Map([...web.adapters, ...native.adapters].map((a) => [a.id, a]));

module.exports = { registry, getAdapter: (id) => registry.get(id) || null };
