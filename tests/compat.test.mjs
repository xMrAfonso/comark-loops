// Pins 0.1.1 behavior: with default options, every document here must expand
// exactly as the published 0.1.1 build does, including thrown error messages.
import test from 'node:test'
import assert from 'node:assert/strict'
import { expandLoops } from '../dist/core.js'
import { expandLoops as expand011 } from 'comark-loops-0.1.1/core'

const binding = (path, extra = {}) => ['binding', { ':value': path, ...extra }]
const loop = (each, children, attrs = {}) => ['for', { ':each': each, ...attrs }, ...children]
const doc = (...nodes) => ({ nodes, frontmatter: { tags: ['a', 'b'] }, meta: { list: [1] } })

const data = {
  rows: [{ id: 'a', name: 'A', url: 'https://a.test', tags: ['x'] }, { id: 'b', name: 'B', url: 'javascript:x', tags: [] }],
  groups: [{ name: 'G1', items: ['i1', 'i2'] }, { name: 'G2', items: [] }],
  empty: [],
  notArray: { a: 1 },
}
const props = { rows: [{ name: 'P' }], row: { name: 'shadowed' }, title: 'T' }

const cases = {
  'item alias bindings': doc(loop('data.rows', [['p', {}, binding('props.row.name')]], { item: 'row' })),
  'default item name and index': doc(loop('data.rows', [binding('props.item.id'), binding('props.i')], { index: 'i' })),
  'nested loops with outer alias': doc(loop('data.groups', [
    loop('props.group.items', [['li', {}, binding('props.it'), binding('props.group.name')]], { item: 'it' }),
  ], { item: 'group' })),
  'alias shadows supplied root props': doc(loop('data.rows', [binding('props.row.name'), binding('props.title')], { item: 'row' })),
  'collection from supplied root props': doc(loop('props.rows', [binding('props.item.name')])),
  'collections from frontmatter and meta': doc(loop('frontmatter.tags', ['t']), loop('meta.list', ['m'])),
  'JSON and literal arrays': doc(loop('["x","y"]', [binding('props.item')]), ['for', { each: ['z'] }, binding('props.item')]),
  'empty, null and missing collections': doc(
    loop('data.empty', ['body', ['template', { name: 'empty' }, 'none']]),
    loop('data.nope', ['body', ['template', { '#empty': '' }, 'missing']]),
    loop('data.rows', [['template', { 'v-slot:default': '' }, binding('props.item.id')], 'ignored']),
  ),
  'empty slot with valid aliases': doc(loop('data.empty', ['x', ['template', { name: 'empty' }, 'e']], { item: 'row', index: 'i', key: 'id' })),
  'non-alias bindings left for the renderer': doc(loop('data.rows', [
    ['card', { ':title': 'props.title', ':x': 'data.rows', ':y': 'props.missing.z', ':z': 'loop.row' }, binding('props.other')],
  ], { item: 'row' })),
  'URL and dangerous props in loops': doc(loop('data.rows', [
    ['a', { ':href': 'props.row.url', ':innerHTML': 'props.row.name', textContent: 'x' }, 'go'],
  ], { item: 'row' })),
  'components with attributes around loops': doc(['card', { ':members': '["a"]', className: 'c' },
    loop('data.rows', [['template', { name: 'footer' }, binding('props.item.name')]]),
  ]),
  'raw HTML and comments': doc(loop('data.rows', [
    ['div', { $: { html: 1 }, ':title': 'props.item.name' }, ['span', {}, 'literal']],
    [null, {}, ' comment '],
    ['for', { $: { html: 1 }, ':each': 'data.rows' }, 'raw for'],
  ])),
  '$ metadata kept': doc(loop('data.rows', [['p', { $: { origin: 1 }, ':v': 'props.item.id' }, 'x']])),
  'forbidden segments read nothing': doc(loop('data.rows.__proto__', ['x']), loop('data.rows', [binding('props.__proto__')])),
  'keys': doc(loop('data.rows', [binding('props.item.id')], { key: 'id' })),
}
const errorCases = {
  'duplicate key': [doc(loop('data.rows', ['x'], { key: 'name' })), { data: { rows: [{ name: 1 }, { name: 1 }] } }],
  'missing key': [doc(loop('data.rows', ['x'], { key: 'nope' })), {}],
  'invalid key path': [doc(loop('data.rows', ['x'], { key: 'a b' })), {}],
  'non-string key': [doc(loop('data.rows', ['x'], { key: 1 })), {}],
  'invalid item alias': [doc(loop('data.rows', ['x'], { item: '__proto__' })), {}],
  'same alias names': [doc(loop('data.rows', ['x'], { item: 'a', index: 'a' })), {}],
  'invalid each path': [doc(loop('rows', ['x'])), {}],
  'invalid each JSON': [doc(loop('[oops', ['x'])), {}],
  'non-array each': [doc(loop('data.notArray', ['x'])), {}],
  'maxIterations': [doc(loop('data.rows', ['x'])), { maxIterations: 1 }],
  'maxDepth': [doc(loop('data.groups', [loop('props.item.items', ['x'])])), { maxDepth: 1 }],
  'maxNodes': [doc(loop('data.rows', [['p', {}, 'x']])), { maxNodes: 3 }],
  'invalid limit': [doc(), { maxNodes: 0 }],
}

for (const [name, input] of Object.entries(cases)) {
  test(`matches 0.1.1: ${name}`, () => {
    const options = { data, props }
    const snapshot = JSON.stringify(input)
    assert.deepEqual(expandLoops(input, options), expand011(input, options))
    assert.equal(JSON.stringify(input), snapshot, 'input must not be mutated')
  })
}
for (const [name, [input, extra]] of Object.entries(errorCases)) {
  test(`matches 0.1.1 errors: ${name}`, () => {
    const options = { data, props, ...extra }
    let expected
    try { expand011(input, options) } catch (error) { expected = error }
    assert.ok(expected, '0.1.1 throws')
    assert.throws(() => expandLoops(input, options), { name: expected.name, message: expected.message })
  })
}
test('pinned 0.1.1 output for a nested alias document', () => {
  const output = expandLoops(cases['nested loops with outer alias'], { data }).nodes
  assert.deepEqual(output.map(li => li.slice(2).map(b => b[1].value)), [['i1', 'G1'], ['i2', 'G1']])
})
test('matches 0.1.1 errors: aliases and keys are validated on empty collections', () => {
  for (const attrs of [{ item: '1bad' }, { key: 3 }, { key: 'a b' }]) {
    const input = doc(loop('data.empty', [], attrs))
    let expected
    try { expand011(input, { data }) } catch (error) { expected = error }
    assert.throws(() => expandLoops(input, { data }), { message: expected.message })
  }
})
test('matches 0.1.1: raw HTML descendants count toward maxNodes', () => {
  const input = doc(['div', { $: { html: 1 } }, ['b', {}, 'x'], 'y'])
  assert.throws(() => expand011(input, { maxNodes: 3 }), /maxNodes/)
  assert.throws(() => expandLoops(input, { maxNodes: 3 }), /maxNodes/)
  assert.deepEqual(expandLoops(input, { maxNodes: 4 }), expand011(input, { maxNodes: 4 }))
})

// The only default-option differences from 0.1.1: inputs 0.1.1 rejected or left empty.
test('differs from 0.1.1 only where 0.1.1 had no result: component props without a props option', () => {
  const input = doc(['card', { ':members': '[1]' }, loop('props.members', ['x'])])
  assert.deepEqual(expand011(input).nodes[0].slice(2), [])
  assert.deepEqual(expandLoops(input).nodes[0].slice(2), ['x'])
})
test('differs from 0.1.1 only where 0.1.1 had no result: non-identifier path segments', () => {
  const input = doc(loop('data.groups.0.items', [binding('props.item')]))
  assert.throws(() => expand011(input, { data }), /Invalid ::for each path: data.groups.0.items/)
  assert.deepEqual(expandLoops(input, { data }).nodes.map(n => n[1].value), ['i1', 'i2'])
})
test('differs from 0.1.1 only where 0.1.1 had no result: raw HTML template is not a slot', () => {
  const input = doc(loop('data.empty', [['template', { $: { html: 1 }, name: 'empty' }, 'raw']]))
  assert.deepEqual(expand011(input, { data }).nodes, ['raw'])
  assert.deepEqual(expandLoops(input, { data }).nodes, [])
})
