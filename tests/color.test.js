// Run with: node tests/color.test.js
const assert = require('node:assert/strict');
const { kmeans, toHex, contrastRatio, composite } = require('../js/color.js');

const red = Array(30).fill([250, 0, 0]);
const green = Array(20).fill([0, 200, 0]);
const blue = Array(10).fill([0, 0, 250]);
const pixels = [...red, ...green, ...blue];

const result = kmeans(pixels, 3);
assert.deepEqual(result.palette.map((p) => p.color), [[250, 0, 0], [0, 200, 0], [0, 0, 250]], 'three clear groups, biggest first');
assert.deepEqual(result.palette.map((p) => p.count), [30, 20, 10]);
assert.ok(result.converged, 'clear groups converge');
assert.equal(result.labels[0], 0, 'labels point at palette order');
assert.equal(result.labels[59], 2);

assert.deepEqual(kmeans(pixels, 3).palette, result.palette, 'same seed gives the same result');

const flat = kmeans(Array(10).fill([9, 9, 9]), 4);
assert.equal(flat.palette.length, 1, 'a one-color image gives one color, empty groups are dropped');

assert.equal(toHex([255, 0, 16]), '#ff0010');
assert.equal(Math.round(contrastRatio([255, 255, 255], [0, 0, 0])), 21);
assert.deepEqual(composite([0, 0, 0], 0.5, [200, 100, 50]), [100, 50, 25]);

console.log('color.test.js: all checks passed');
