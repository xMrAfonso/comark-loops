// Parity check: the props scope used for `:each="props.*"` must match what Comark's
// Vue renderer gives `{{ props.* }}` at the same position in the rendered tree.
import test from 'node:test'
import assert from 'node:assert/strict'
import { h, createSSRApp, Suspense, defineComponent } from 'vue'
import { renderToString } from '@vue/server-renderer'
import { parseMarkdown } from 'comark'
import binding from 'comark/plugins/binding'
import { MarkdownDocument } from '@comark/vue'
import { Binding } from '@comark/vue/plugins/binding'
import { renderHtml } from '@comark/html'
import { Binding as HtmlBinding } from '@comark/html/plugins/binding'
import { loops } from '../dist/index.js'

const Card = defineComponent({
  setup(_, { slots }) {
    return () => h('section', [slots.default?.(), h('footer', slots.footer?.())])
  },
})
async function renderVue(source, data, options = {}) {
  const tree = await parseMarkdown(source, { plugins: [binding(), loops({ data, ...options })] })
  const app = createSSRApp({
    render: () => h(Suspense, null, {
      default: () => h(MarkdownDocument, { value: tree, data, components: { Binding, card: Card } }),
    }),
  })
  return renderToString(app)
}

const data = { people: [{ name: 'Ada' }, { name: 'Lin' }] }
const cases = {
  'JSON attribute': `::card{:members='["Ada","Lin"]'}
{{ props.members.0 }}|{{ props.members.1 }}

:::for{:each="props.members"}
- {{ ALIAS.item }}
:::
::`,
  'data path attribute': `::card{:members="data.people"}
{{ props.members.0.name }}|{{ props.members.1.name }}

:::for{:each="props.members" item="p"}
- {{ ALIAS.p.name }}
:::
::`,
  'named slot': `::card{:members="data.people"}
body
#footer
{{ props.members.0.name }}|{{ props.members.1.name }}

:::for{:each="props.members" item="p"}
- {{ ALIAS.p.name }}
:::
::`,
  'whole scope forwarded': `::card{:members='["Ada","Lin"]'}
:::card{:outer="props"}
{{ props.outer.members.0 }}|{{ props.outer.members.1 }}

::::for{:each="props.outer.members"}
- {{ ALIAS.item }}
::::
:::
::`,
  'whole scope forwarded past a sibling with a template attribute': `::card{:members='["Ada","Lin"]'}
:::card{template="hello"}
:::

:::card{:outer="props"}
{{ props.outer.members.0 }}|{{ props.outer.members.1 }}

::::for{:each="props.outer.members"}
- {{ ALIAS.item }}
::::
:::
::`,
  'forwarded through nested components': `::card{:team='{"members":["Ada","Lin"]}'}
:::card{:members="props.team.members"}
{{ props.members.0 }}|{{ props.members.1 }}

::::for{:each="props.members"}
- {{ ALIAS.item }}
::::
:::
::`,
}
for (const [name, template] of Object.entries(cases)) {
  for (const aliasRoot of ['props', 'loop']) {
    test(`Vue renderer and expansion agree on props scope: ${name} (${aliasRoot})`, async () => {
      const html = await renderVue(template.replaceAll('ALIAS', aliasRoot), data, { aliasRoot })
      assert.match(html, /Ada\|Lin/, 'renderer resolves the same props scope')
      assert.match(html, /<li>Ada<\/li>.*<li>Lin<\/li>/s, 'loop expanded from that scope')
    })
  }
}
test('HTML renderer agrees for path attributes outside named slots', async () => {
  const source = cases['data path attribute'].replaceAll('ALIAS', 'loop')
  const html = await renderHtml(source, { plugins: [binding(), loops({ data, aliasRoot: 'loop' })], components: { Binding: HtmlBinding }, data })
  assert.match(html, /Ada\|Lin/)
  assert.match(html, /<li>\s*Ada\s*<\/li>.*<li>\s*Lin\s*<\/li>/s)
})
