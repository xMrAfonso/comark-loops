// Compares expansion speed of the published 0.1.0 and 0.1.1 builds with this build.
// Run with `bun run bench` (builds first, then runs under Node).
import { expandLoops as v010 } from 'comark-loops-0.1.0/core'
import { expandLoops as v011 } from 'comark-loops-0.1.1/core'
import { expandLoops as current } from '../dist/core.js'

const limits = { maxIterations: 1e6, maxNodes: 1e7, maxDepth: 64 }
const doc = (...nodes) => ({ nodes, frontmatter: {}, meta: {} })
const loop = (each, children, attrs = {}) => ['for', { ':each': each, ...attrs }, ...children]
const binding = path => ['binding', { ':value': path }]

// Each scenario builds its document for an alias root ('props' or 'loop').
const scenarios = {
  'large document, no loops (40k nodes)': {
    build: () => doc(...Array.from({ length: 5000 }, (_, i) => ['section', { id: `s${i}`, class: 'c' },
      ['h2', {}, `Title ${i}`], ['p', {}, 'Text ', ['strong', {}, 'bold'], binding('data.x')]])),
    data: { x: 1 },
  },
  '1,000 iterations with attribute bindings': {
    build: a => doc(loop('data.rows', [
      ['card', { ':title': `${a}.row.name`, ':href': `${a}.row.url`, ':count': `${a}.i`, class: 'card' },
        ['p', {}, binding(`${a}.row.name`), ' ', binding('data.global')]],
    ], { item: 'row', index: 'i', key: 'id' })),
    data: { global: 'g', rows: Array.from({ length: 1000 }, (_, i) => ({ id: i, name: `Row ${i}`, url: `https://x.test/${i}` })) },
  },
  'deep nesting (10 nested loops x2, 2,000 nested elements)': {
    build: a => {
      let body = [binding(`${a}.l9`)]
      for (let level = 9; level >= 0; level--) {
        const each = level === 0 ? 'data.pair' : `${a}.l${level - 1}.next`
        body = [loop(each, [['div', {}, ...body]], { item: `l${level}` })]
      }
      let deep = 'leaf'
      for (let i = 0; i < 2000; i++) deep = ['div', {}, deep]
      return doc(...body, deep)
    },
    data: (() => {
      let next = [{ v: 1 }, { v: 2 }]
      for (let i = 0; i < 10; i++) next = [{ next }, { next }]
      return { pair: next }
    })(),
  },
  'component-prop collections (200 components x 5 members)': {
    build: a => doc(...Array.from({ length: 200 }, (_, i) => ['team-card', { ':members': 'data.teams.' + i, class: 'team' },
      ['h3', {}, `Team ${i}`],
      loop('props.members', [['li', { ':data-id': `${a}.m.id` }, binding(`${a}.m.name`)]], { item: 'm' })])),
    data: { teams: Array.from({ length: 200 }, (_, t) => Array.from({ length: 5 }, (_, m) => ({ id: `${t}-${m}`, name: `M${m}` }))) },
    // 0.1.1 cannot read enclosing component props, so it has no comparable run.
    skip011: true,
  },
}

function measure(fn) {
  for (let i = 0; i < 20; i++) fn()
  const times = []
  const deadline = performance.now() + 1500
  while (performance.now() < deadline || times.length < 30) {
    const start = performance.now()
    fn()
    times.push(performance.now() - start)
  }
  times.sort((a, b) => a - b)
  return times[Math.floor(times.length / 2)]
}
const builds = [
  ['0.1.0', v010, 'loop', {}],
  ['0.1.1', v011, 'props', {}],
  ['0.1.2', current, 'props', {}],
  ['0.1.2 aliasRoot=loop', current, 'loop', { aliasRoot: 'loop' }],
]
const rows = []
for (const [name, scenario] of Object.entries(scenarios)) {
  const row = { scenario: name }
  for (const [label, expand, aliasRoot, options] of builds) {
    if (label === '0.1.1' && scenario.skip011) { row[label] = 'n/a'; continue }
    const input = scenario.build(aliasRoot)
    try {
      row[label] = `${measure(() => expand(input, { ...limits, ...options, data: scenario.data })).toFixed(3)} ms`
    } catch (error) {
      row[label] = `throws: ${error.message}`
    }
  }
  rows.push(row)
}
console.log(`${typeof Bun === 'undefined' ? `Node ${process.version}` : `Bun ${Bun.version}`}, median time per expansion`)
console.table(rows)
