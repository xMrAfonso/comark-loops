// New in 0.1.2: the alias root option, collections from enclosing component props,
// Comark-style path segments, and the raw HTML fixes. Scenarios are modeled on a
// wiki consumer that expands at parse time with `aliasRoot: 'loop'`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { expandLoops, expandDocument } from '../dist/core.js'
import { expandLoops as expandFromRoot } from '../dist/index.js'

const value = path => ['loop-value', { ':value': path }]
const loop = (each, children, attrs = {}) => ['for', { ':each': each, ...attrs }, ...children]
const doc = (...nodes) => ({ nodes, frontmatter: {}, meta: {} })
const get = (document, options = {}) => expandLoops(document, options).nodes
const values = nodes => nodes.map(node => node[1].value)
const LOOP = { aliasRoot: 'loop' }

test('aliasRoot gives loop aliases their own namespace', () => {
  const people = [{ name: 'Ada', image: 'https://img.test/ada.png' }, { name: 'Lin', image: 'javascript:x' }]
  const output = get(doc(loop('data.people', [
    value('loop.person.name'),
    ['img', { ':src': 'loop.person.image', ':alt': 'props.person.name' }],
  ], { item: 'person' })), { ...LOOP, data: { people } })
  assert.deepEqual(values(output.filter(n => n[0] === 'loop-value')), ['Ada', 'Lin'])
  const images = output.filter(n => n[0] === 'img')
  assert.equal(images[0][1].src, 'https://img.test/ada.png')
  assert.equal(images[1][1].src, undefined, 'unsafe URL dropped')
  // props.* is no longer shadowed by aliases; it stays for the renderer.
  assert.equal(images[0][1][':alt'], 'props.person.name')
})
test('aliasRoot resolves nested aliases, indexes and missing aliases', () => {
  const groups = [{ name: 'G', items: [{ id: 'x' }, { id: 'y' }] }]
  const output = get(doc(loop('data.groups', [
    loop('loop.group.items', [['li', { ':data-part-0': 'loop.group.name' }, value('loop.item.id'), value('loop.i'), value('loop.missing.deep')]],
      { index: 'i' }),
  ], { item: 'group' })), { ...LOOP, data: { groups } })
  assert.deepEqual(output.map(li => [li[1]['data-part-0'], ...values(li.slice(2))]), [
    ['G', 'x', 0, undefined], ['G', 'y', 1, undefined],
  ])
})
test('default aliasRoot keeps props.<alias> and leaves loop.* alone', () => {
  const output = get(doc(loop('data.rows', [value('props.row'), value('loop.row')], { item: 'row' })), { data: { rows: ['r'] } })
  assert.equal(output[0][1].value, 'r')
  assert.equal(output[1][1][':value'], 'loop.row')
})
test('aliasRoot is validated', () => {
  for (const bad of ['data', 'meta', 'frontmatter', '__proto__', 'two words', '', 3]) {
    assert.throws(() => expandLoops(doc(), { aliasRoot: bad }), /aliasRoot must be/)
  }
  assert.doesNotThrow(() => expandLoops(doc(), { aliasRoot: 'props' }))
})

test('collections from enclosing component props follow the renderer scope', () => {
  const people = [{ name: 'Ada' }, { name: 'Lin' }]
  for (const options of [{}, LOOP]) {
    const alias = options.aliasRoot === 'loop' ? 'loop' : 'props'
    const body = [value(`${alias}.member.name`)]
    const fromJson = get(doc(['container', { ':members': JSON.stringify(people) }, loop('props.members', body, { item: 'member' })]), options)
    assert.deepEqual(values(fromJson[0].slice(2)), ['Ada', 'Lin'])
    const fromData = get(doc(['container', { ':members': 'data.people' }, loop('props.members', body, { item: 'member' })]), { ...options, data: { people } })
    assert.deepEqual(values(fromData[0].slice(2)), ['Ada', 'Lin'])
  }
})
test('component props come from the nearest scope, forwarded lazily through outer scopes', () => {
  const tree = doc(['outer', { ':team': '{"members":["a","b"]}' },
    ['p', {}, ['inner', { ':members': 'props.team.members', className: 'ignored' },
      loop('props.members', [value('loop.item')])]],
  ])
  const inner = get(tree, LOOP)[0][2][2]
  assert.deepEqual(values(inner.slice(2)), ['a', 'b'])
  // An element with attributes starts a new scope; names it lacks resolve to undefined.
  const shadowed = doc(['outer', { ':members': '["a"]' }, ['section', { id: 's' }, loop('props.members', ['x'])]])
  assert.deepEqual(get(shadowed, LOOP)[0][2].slice(2), [])
  // className is exposed as class.
  const classes = get(doc(['box', { ':className': '["c1","c2"]' }, loop('props.class', [value('loop.item')])]), LOOP)
  assert.deepEqual(values(classes[0].slice(2)), ['c1', 'c2'])
})
test('slot templates inherit their parent scope; sibling scopes do not leak', () => {
  const tree = doc(['card', { ':members': '["m"]' },
    ['template', { name: 'footer' }, loop('props.members', [value('loop.item')])],
    ['template', { 'v-slot:aside': '' }, loop('props.members', [value('loop.item')])],
  ], ['other', { title: 't' }, loop('props.members', ['leaked'])])
  const [card, other] = get(tree, LOOP)
  assert.deepEqual(values(card[2].slice(2)), ['m'])
  assert.deepEqual(values(card[3].slice(2)), ['m'])
  assert.deepEqual(other.slice(2), [])
})
test('loop iterations inside a component share its scope; aliases flow into component attributes', () => {
  const tree = doc(loop('data.groups', [
    ['group-card', { ':members': 'loop.group.items', $: { origin: 'generated' } },
      loop('props.members', [value('loop.member')], { item: 'member' })],
  ], { item: 'group' }))
  const output = get(tree, { ...LOOP, data: { groups: [{ items: [1, 2] }, { items: [3] }] } })
  assert.deepEqual(output.map(card => values(card.slice(2))), [[1, 2], [3]])
  assert.deepEqual(output[0][1].$, tree.nodes[0][2][1].$, '$ is preserved')
  assert.notEqual(output[0][1].$, tree.nodes[0][2][1].$, '$ is copied, not shared')
})
test('$ alone does not create a scope', () => {
  const tree = doc(['card', { ':members': '["a"]' }, ['p', { $: { line: 1 } }, loop('props.members', ['x'])]])
  assert.deepEqual(get(tree, LOOP)[0][2].slice(2), ['x'])
})
test('default aliasRoot: supplied root props win, enclosing scopes are the fallback', () => {
  const tree = doc(['card', { ':rows': '["scope"]', ':only': '["scope-only"]' },
    loop('props.rows', [value('props.item')]), loop('props.only', [value('props.item')])])
  const output = get(tree, { props: { rows: ['root'] } })[0].slice(2)
  assert.deepEqual(values(output), ['root', 'scope-only'])
  // With a dedicated alias root, props follow the renderer: the nearest scope wins.
  assert.deepEqual(values(get(tree, { ...LOOP, props: { rows: ['root'] } })[0].slice(2, 3)), [undefined])
  const scoped = get(doc(['card', { ':rows': '["scope"]' }, loop('props.rows', [value('loop.item')])]), { ...LOOP, props: { rows: ['root'] } })
  assert.deepEqual(values(scoped[0].slice(2)), ['scope'])
  // Outside any component, supplied props are the document-level scope.
  assert.deepEqual(values(get(doc(loop('props.rows', [value('loop.item')])), { ...LOOP, props: { rows: ['root'] } })), ['root'])
})
test('scope lookup reads own data properties only and never runs getters', () => {
  const people = Object.defineProperty({}, 'list', { get() { throw new Error('getter ran') }, enumerable: true })
  const tree = doc(['card', { ':members': 'data.people.list', ':proto': 'data.__proto__' },
    loop('props.members', ['x']), loop('props.proto', ['y']), loop('props.__proto__', ['z'])])
  assert.deepEqual(get(tree, { ...LOOP, data: { people } })[0].slice(2), [])
})

test('path segments follow Comark: indexes, encoded names and column IDs', () => {
  const data = { 'Customer%20List': [{ 'col-1': 'Acme', 'Ünïcode': 'u' }], groups: [{ members: ['a', 'b'] }] }
  const output = get(doc(
    loop('data.Customer%20List', [value('loop.row.col-1'), value('loop.row.Ünïcode')], { item: 'row', key: 'col-1' }),
    loop('data.groups.0.members', [value('loop.item')]),
  ), { ...LOOP, data })
  assert.deepEqual(values(output), ['Acme', 'u', 'a', 'b'])
  assert.deepEqual(values(get(doc(loop('data.rows', [value('props.item.0')])), { data: { rows: [['first']] } })), ['first'])
})
test('path segments still reject whitespace, empty segments and forbidden names', () => {
  assert.throws(() => get(doc(loop('data.Customer List', ['x']))), /Invalid ::for each path: data.Customer List/)
  assert.throws(() => get(doc(loop('data..rows', ['x']))), /Invalid ::for each path/)
  assert.throws(() => get(doc(loop('data.rows', ['x'], { key: 'a..b' })), { data: { rows: [{}] } }), /Invalid ::for key path/)
  assert.throws(() => get(doc(loop('data.rows', ['x'], { key: 'constructor' })), { data: { rows: [{}] } }), /Invalid ::for key path/)
  const kept = get(doc(loop('data.rows', [value('props.item.a b')])), { data: { rows: [{}] } })
  assert.equal(kept[0][1][':value'], 'props.item.a b', 'not a path this plugin reads, so left alone')
})

test('raw HTML <template> is never treated as a loop slot', () => {
  const raw = ['template', { $: { html: 1 }, name: 'empty' }, 'raw']
  const output = get(doc(loop('data.rows', ['body', raw])), { data: { rows: [1] } })
  assert.deepEqual(output.map(n => (Array.isArray(n) ? n[0] : n)), ['body', 'template'])
  assert.deepEqual(get(doc(loop('data.rows', ['body', raw])), { data: { rows: [] } }), [])
})
test('raw HTML and comment subtrees are copied, not shared with the input', () => {
  const tree = doc(loop('data.rows', [['div', { $: { html: 1 } }, ['b', { class: 'x' }, 'bold']], [null, {}, 'c']]))
  const [div1, , div2] = get(tree, { data: { rows: [1, 2] } })
  const source = tree.nodes[0][2]
  assert.equal(JSON.stringify(div1), JSON.stringify(source))
  assert.notEqual(div1[2], source[2])
  assert.notEqual(div1[2][1], source[2][1])
  assert.notEqual(div1[2], div2[2])
  // `$` metadata is copied too, on raw roots, raw descendants and ordinary elements.
  const meta = doc(['div', { $: { html: 1 } }, ['span', { $: { html: 1 } }, 'hi']], ['p', { $: { line: 1 } }, 'x'])
  const [rawRoot, plain] = get(meta)
  rawRoot[1].$.html = 0
  rawRoot[2][1].$.html = 0
  plain[1].$.line = 9
  assert.equal(meta.nodes[0][1].$.html, 1)
  assert.equal(meta.nodes[0][2][1].$.html, 1)
  assert.equal(meta.nodes[1][1].$.line, 1)
})

test('deep ASTs and wide outputs do not hit call-stack or argument limits', () => {
  let deep = 'leaf'
  for (let i = 0; i < 50000; i++) deep = ['div', {}, deep]
  assert.doesNotThrow(() => expandLoops(doc(deep), { maxNodes: 100000 }))
  let deepScope = loop('props.members', ['found'])
  for (let i = 0; i < 2000; i++) deepScope = ['div', { ':members': 'props.members' }, deepScope]
  deepScope[1][':members'] = '[1]'
  let node = get(doc(deepScope), LOOP)[0]
  while (node[0] === 'div') node = node[2]
  assert.equal(node, 'found')
  const wide = get(doc(loop('data.rows', ['a', 'b', 'c'])), { data: { rows: Array(150000).fill(0) }, maxIterations: 150000, maxNodes: 500000 })
  assert.equal(wide.length, 450000)
})
test('expandDocument and the root entry are the same transform', () => {
  assert.equal(expandDocument, expandLoops)
  assert.equal(expandFromRoot, expandLoops)
})

test('forwarding chains as deep as the default limits allow do not overflow the stack', () => {
  let tree = loop('props.members', ['found'])
  for (let i = 0; i < 6000; i++) tree = ['div', { ':members': 'props.members' }, tree]
  tree[1][':members'] = '[1]'
  let node = get(doc(tree))[0]
  while (node[0] === 'div') node = node[2]
  assert.equal(node, 'found')
})
test('a whole forwarded props scope is read key by key', () => {
  const tree = doc(['card', { ':members': '["Ada"]' },
    ['inner', { ':outer': 'props' }, loop('props.outer.members', [value('loop.item')])]])
  const inner = get(tree, LOOP)[0][2]
  assert.deepEqual(values(inner.slice(2, 3)), ['Ada'])
  assert.throws(() => get(doc(['card', { ':x': '1' }, ['inner', { ':outer': 'props' }, loop('props.outer', ['x'])]]), LOOP),
    /must resolve to an array/)
})
test('class and className resolve in the renderer order', () => {
  const tree = doc(['box', { className: 'init', ':class': '["class"]', ':className': '["name"]' }, loop('props.class', [value('loop.item')])])
  assert.deepEqual(values(get(tree, LOOP)[0].slice(2)), ['class'])
  const later = doc(['box', { ':class': '["class"]', ':className': '["name"]' }, loop('props.class', [value('loop.item')])])
  assert.deepEqual(values(get(later, LOOP)[0].slice(2)), ['name'])
  assert.deepEqual(get(doc(['box', { ':className': '["a"]' }, loop('props.className', ['x'])]), LOOP)[0].slice(2), [])
})
test('values the renderer filters out are skipped, keeping an earlier duplicate', () => {
  const unsafe = doc(['card', { ':members': '[{"template":"layout-id"}]' }, loop('props.members', ['x'])])
  assert.deepEqual(get(unsafe, LOOP)[0].slice(2), [])
  const nested = doc(['card', { ':members': '[{"a":{"innerHTML":"x"}}]' }, loop('props.members', ['x'])])
  assert.deepEqual(get(nested, LOOP)[0].slice(2), [])
  const earlier = doc(['card', { members: 'plain', ':members': '[{"setup":1}]' }, loop('props.members', ['x'])])
  assert.throws(() => get(earlier, LOOP), /must resolve to an array/, 'falls back to the earlier plain string')
})
test('forwarding a whole scope ignores unrelated siblings and outer loop items', () => {
  const inner = ['inner', { ':outer': 'props' }, loop('props.outer.members', [value('loop.item')])]
  const sibling = doc(['card', { ':members': '["Ada"]' }, ['other', { template: 'hello' }], inner])
  assert.deepEqual(values(get(sibling, LOOP)[0][3].slice(2)), ['Ada'])
  const outerItem = doc(loop('data.posts', [['card', { ':members': '["Ada"]' }, inner]], { item: 'post' }))
  assert.deepEqual(values(get(outerItem, { ...LOOP, data: { posts: [{ template: 'blog' }] } })[0][2].slice(2)), ['Ada'])
  // A forwarded scope that itself defines an unsafe prop is dropped, as in the renderer.
  const unsafe = doc(['card', { ':members': '["Ada"]', template: 'x' }, inner])
  assert.deepEqual(get(unsafe, LOOP)[0][2].slice(2), [])
})
test('deep chains with several candidates per prop do not overflow the stack', () => {
  let n = loop('props.class', ['found'])
  // Two candidates per level; `:class` comes later, so it wins in the renderer's order.
  for (let i = 0; i < 6000; i++) n = ['div', { ':className': 'data.nope', ':class': 'props.class' }, n]
  n[1] = { ':class': '[1]' }
  let node = get(doc(n), LOOP)[0]
  while (node[0] === 'div') node = node[2]
  assert.equal(node, 'found')
  let forwarded = loop('props.outer.members', ['found'])
  for (let i = 0; i < 3000; i++) forwarded = ['div', { ':outer': 'props', ':members': 'props.outer.members' }, forwarded]
  // Each level reads `members` from its grandparent, so the two outermost levels supply it.
  forwarded[1] = { ':members': '[1]' }
  forwarded[2][1] = { ':outer': 'props', ':members': '[1]' }
  let leaf = get(doc(forwarded), LOOP)[0]
  while (leaf[0] === 'div') leaf = leaf[2]
  assert.equal(leaf, 'found')
})
test('the unsafe-value filter also applies to alias-rewritten attributes', () => {
  const tree = doc(loop('data.groups', [['card', { ':members': 'loop.g' }, loop('props.members', ['x'])]], { item: 'g' }))
  assert.deepEqual(get(tree, { ...LOOP, data: { groups: [[{ template: 'x', name: 'Ada' }]] } })[0].slice(2), [])
})
test('slot detection matches the renderer for empty v-slot and nested templates', () => {
  const emptySlot = doc(['card', { ':members': '["Ada"]' }, ['template', { 'v-slot:': '' }, loop('props.members', ['x'])]])
  assert.deepEqual(get(emptySlot, LOOP)[0][2].slice(2), [])
  const nested = doc(['card', { ':members': '["Ada"]' }, ['template', { name: 'footer' }, ['template', { name: 'inner' }, loop('props.members', ['x'])]]])
  assert.deepEqual(get(nested, LOOP)[0][2][2].slice(2), [])
})
test('bound URL props in a scope follow the renderer URL rules', () => {
  const src = doc(['card', { ':src': 'data.src' }, loop('props.src', ['x'])])
  assert.throws(() => get(src, { ...LOOP, data: { src: 'data:image/png;base64,AAAA' } }), /must resolve to an array/, 'image data URL is kept')
  const poster = doc(['card', { ':poster': 'data.poster' }, loop('props.poster', ['x'])])
  assert.deepEqual(get(poster, { ...LOOP, data: { poster: 'data:text/plain,document' } })[0].slice(2), [], 'non-image data URL is dropped')
  assert.deepEqual(get(poster, { ...LOOP, data: { poster: 'javascript%3Aalert(1)' } })[0].slice(2), [], 'percent-encoded script URL is dropped')
})
test('the unsafe-value filter inspects values under every key', () => {
  const tree = doc(['card', { ':members': 'data.members' }, loop('props.members', ['x'])])
  const members = JSON.parse('[{"label":"Ada","constructor":{"template":"layout"}}]')
  assert.deepEqual(get(tree, { ...LOOP, data: { members } })[0].slice(2), [])
})
test('forwarding a scope with many attributes stays linear', () => {
  const attrs = { ':members': '[1]' }
  for (let i = 0; i < 4000; i++) attrs[`a${i}`] = 'x'
  const tree = doc(['card', attrs, ['inner', { ':outer': 'props' }, loop('props.outer.members', ['found'])]])
  const start = performance.now()
  assert.deepEqual(get(tree, LOOP)[0][2].slice(2), ['found'])
  assert.ok(performance.now() - start < 500, `took ${performance.now() - start} ms`)
})
test('the first v-slot key decides whether a template is a slot', () => {
  const tree = doc(['card', { members: ['outer'] },
    ['template', { 'v-slot:': '', 'v-slot:footer': '', members: ['inner'] }, loop('props.members', [value('loop.item')])]])
  assert.deepEqual(values(get(tree, LOOP)[0][2].slice(2)), ['inner'])
})
test('VNode marker attributes are dropped in every spelling', () => {
  const tree = doc(['card', { ':v-bind:__v_isvnode': '["x"]' }, loop('props.v-bind:__v_isvnode', ['x'])])
  assert.deepEqual(get(tree, LOOP)[0].slice(2), [])
})
test('entity-encoded script URLs are dropped like in the renderer', () => {
  for (const url of ['"java&#x73;cript:alert(1)"', '"javascript&colon;alert(1)"', '"data&#58;text/html,hi"']) {
    const tree = doc(['div', { href: ['Ada'], ':href': url }, loop('props.href', [value('loop.item')])])
    assert.deepEqual(values(get(tree, LOOP)[0].slice(2)), ['Ada'])
  }
})
