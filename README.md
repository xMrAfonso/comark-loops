# comark-loops

Framework-agnostic `::for` loops for [Comark](https://comark.dev), without Knap or a fork of the Comark renderer. The package contains only a parser plugin and standalone AST transformer, with no framework components or dependencies.

**Status:** early preview (`0.1.2`). Requires Comark `>=0.7.0 <0.10.0`; tested with `0.7.0`, `0.8.1` and `0.9.2`. This package is **not** the cancelled upstream [PR #415](https://github.com/comarkdown/comark/pull/415): it offers a deliberately different, parse-time AST expansion strategy to avoid depending on private renderer hooks.

## Syntax

```md
::for{:each="data.characters" item="character" index="i" key="id"}
:::if{:value="props.character.visible"}
### {{ props.character.name }}
Health: {{ props.character.health }} (index {{ props.i }})
:::
#empty
No characters available.
::
```

- `:each` is a path rooted at `data`, `frontmatter`, `meta`, or `props`, a JSON array string, or a literal array.
- `item` defaults to `"item"`; `index` is an optional zero-based alias.
- `key` is an optional item property path; unique string/number values are validated.
- `#empty` renders when the collection is empty or absent. A `#default` slot, if present, replaces the loop body. Slots may be named with `name`, `#name` or `v-slot:name`.
- Nested `::for`, `::if` (when separately registered in the chosen renderer), component attribute bindings (`:value="props.item.foo"`), and inline `{{ props.item.foo }}` work. Import and register Comark's `binding()` plugin and matching `Binding` renderer for inline interpolation.
- Supports regular Markdown and components in loop bodies.

## Install

```sh
bun add comark-loops
```

Use a Comark `0.7`, `0.8` or `0.9` release and the matching renderer for your application. The HTML example additionally needs the matching `@comark/html`.

### Any renderer / framework

Register `loops({ data })` alongside Comark's parser plugins, then pass the expanded document to your renderer's document API. The transformer emits ordinary Comark AST nodes, so loop expansion does not depend on a UI framework or browser. Register the renderer's own `Binding` and `If` handlers when using interpolation or conditionals.

You can also transform an existing document without importing Comark or a framework at runtime:

```ts
import { expandLoops } from 'comark-loops/core'

const expanded = expandLoops(parsedDocument, { data })
// Pass expanded to your renderer's document API.
```

Data changes require running expansion again against the original, unexpanded document. Call the same plugin or transformer from your application's update lifecycle.

### Parser + HTML renderer

```ts
import { parseMarkdown } from 'comark'
import binding from 'comark/plugins/binding'
import security from 'comark/plugins/security'
import { renderHtml } from '@comark/html'
import { Binding, If } from '@comark/html/plugins/binding'
import { loops } from 'comark-loops'

const data = {
  characters: [{ id: '1', name: 'Ada', health: 80, visible: true }],
}
const source = `::for{:each="data.characters" item="character" key="id"}
## {{ props.character.name }}
::`

const document = await parseMarkdown(source, {
  plugins: [binding(), loops({ data }), security()],
})
const html = await renderHtml(source, {
  plugins: [binding(), loops({ data }), security()],
  components: { Binding, If },
  data,
})
```

`loops()` modifies the **parsed AST only**. It does not rewrite your saved Markdown. When using `renderHtml`, pass the original Markdown string and register the same plugins. The separate `parseMarkdown` example demonstrates AST inspection and transformations; `renderHtml` expects a string rather than a pre-parsed document.

## API and limits

```ts
loops({
  data: { rows: [...] },
  props: { title: 'Roster' }, // optional document-level props
  aliasRoot: 'props',         // where loop aliases live (see below)
  maxIterations: 1000,        // total, not per loop
  maxDepth: 12,               // nested loops
  maxNodes: 20000,            // expanded AST nodes, including raw HTML descendants
})
```

| Option | Default | Description |
| --- | --- | --- |
| `data` | `{}` | Data for collections. Pass the same object to the renderer. |
| `props` | `{}` | Document-level props for collections. |
| `aliasRoot` | `'props'` | Root under which `item` and `index` aliases are bound. |
| `maxIterations` | `1000` | Total iterations across all loops in the document. |
| `maxDepth` | `12` | Maximum nested `::for` depth. |
| `maxNodes` | `20000` | Maximum output AST nodes. |

You may call `expandLoops(parsedDocument, options)` directly (`expandDocument` is the same function). The transformer returns a new document, without changing the original. Data is resolved by own-property dot paths; it does not execute JavaScript expressions or getters. Duplicate or invalid keys, excessive expansion, and invalid non-array collections throw. Limits must be positive safe integers. Unsafe URL schemes in loop-bound attributes are suppressed.

The URL guard is not a complete HTML sanitizer. For untrusted content, use Comark's `security()` plugin after `loops()` so it checks expanded attributes and any configured tag or URL restrictions. The standalone transformer does not enable that plugin automatically.

## Scoping

Expansion rewrites only bindings that refer to **loop aliases**. Every other binding (`data.*`, `frontmatter.*`, `meta.*`, component props) is left in place for the renderer, which already resolves it at render time. Collections are the exception: `:each` must be resolved during expansion, so the plugin reads it itself, following the same rules as the renderer.

### Where aliases live: `aliasRoot`

By default (`aliasRoot: 'props'`), aliases are read as `props.<alias>`, matching Comark's proposed native `::for`. Inside a loop, an alias shadows any prop with the same name, and `props.<name>` that is not an alias is left to the renderer.

Set `aliasRoot` to any other identifier to give aliases their own namespace:

```ts
loops({ data, aliasRoot: 'loop' })
```

```md
::for{:each="data.groups" item="group"}
## {{ loop.group.name }}

:::for{:each="loop.group.members" item="person"}
:::person-card{:person="loop.person" :avatar="loop.person.image"}
:::
:::
::
```

With a dedicated root:

- `loop.<alias>...` is always resolved during expansion. A missing or out-of-scope alias resolves to `undefined` rather than reaching the renderer, which has no such namespace.
- `props.*` is never shadowed by aliases. It means component props (or supplied `props` at document level), exactly as in the renderer.
- `data`, `frontmatter` and `meta` cannot be used as alias roots.

### Collections from enclosing component props

`:each="props.<name>"` reads a prop of the enclosing component, the same value the renderer would give `{{ props.<name> }}` at that position:

```md
::team-card{:members="data.people"}
:::for{:each="props.members" item="person"}
- {{ props.person.name }}
:::
::
```

The rule mirrors Comark's component renderers (verified against `@comark/vue` 0.7.0, 0.8.1 and 0.9.2):

1. The `props` scope is the nearest ancestor element with any own attribute other than `$`. An ancestor `::for` is not an element: after expansion its children belong to its parent.
2. A `<template>` used as a named slot (a `name` or `v-slot:` attribute) does not start a scope; its children see the parent's scope.
3. The scope's values are that element's resolved attributes: `:` attributes are JSON-parsed, falling back to a path read against the scope above it; plain attributes are used as written; `className` is exposed as `class`.
4. Outside any such element, `props` is the `props` option.

Only the requested key is resolved, on demand, and cached per scope, so documents that do not use this pay nothing for it.

Precedence for `:each="props.<name>"` depends on `aliasRoot`:

| `aliasRoot` | Lookup order |
| --- | --- |
| `'props'` (default) | Loop alias, then the `props` option, then the enclosing scope. Keeps 0.1.1's results where the `props` option defines the name. |
| anything else | The enclosing scope, then (outside any component) the `props` option. Identical to the renderer. |

Comark's HTML renderer differs from its component renderers in two ways: it does not JSON-parse `:` attributes when building the props scope, and a named `<template>` starts its own scope. Path attributes outside named slots (`:members="data.people"`) behave the same in every renderer.

### Path segments

Paths split on `.` like Comark's own `get()`. Segments may be anything without whitespace or dots, so array indexes (`data.groups.0.members`), percent-encoded names (`data.Customer%20List`) and non-identifier column IDs (`loop.row.col-1`) all work. The same applies to `key` paths. Whitespace, empty segments and `__proto__`, `prototype` and `constructor` are rejected, and only own data properties are read: unlike Comark's `in` check, prototypes and getters are never consulted.

### Raw HTML and comments

Authored raw HTML and comments are preserved literally and their contents are never expanded. A raw HTML `<template>` is content, not a `#default` or `#empty` slot. Preserved subtrees are copied, so the output never shares nodes with the input.

## Compatibility

0.1.2 is a drop-in update for 0.1.1: with default options, documents expand exactly as they did in 0.1.1, including error messages (pinned against the published 0.1.1 build in `tests/compat.test.mjs`). The only default-option outputs that change are cases 0.1.1 could not handle:

| Behavior | 0.1.0 | 0.1.1 | 0.1.2 default | 0.1.2 `aliasRoot: 'loop'` |
| --- | --- | --- | --- | --- |
| Alias syntax | `loop.<alias>` | `props.<alias>` | `props.<alias>` | `loop.<alias>` |
| `props.<alias>` when a prop has the same name | prop | alias | alias | prop |
| `:each="props.x"` inside a component | nearest component | `props` option only | `props` option, else nearest component | nearest component |
| Missing alias in an attribute | `undefined` | left for the renderer | left for the renderer | `undefined` |
| Segments like `0`, `col-1`, `A%20B` | yes | invalid | yes | yes |
| Non-alias `:attr="props.x"` with `props` option | filled in at document level | left for the renderer | left for the renderer | left for the renderer |
| Raw HTML `<template>` as `#empty` | ignored | treated as slot | ignored | ignored |
| Raw HTML and comment descendants | shared with input | shared with input | copied | copied |

Code written for 0.1.0's `loop.*` syntax works with `aliasRoot: 'loop'`. Two 0.1.0 behaviors are intentionally not restored: supplied `props` are not written into non-alias attributes (pass the same values to your renderer instead), and getters on reactive proxies are not read (pass plain data or unwrapped values).

## Rendering behavior

This plugin expands loops in Comark's public `post()` parser hook. It preserves source Markdown and produces ordinary AST nodes that your chosen renderer can consume, including on the server.

- Data changes require reparsing the original source or expanding the original document again.
- `key` validates item identity and uniqueness; it does not supply framework reconciliation keys or guarantee child component state across updates.
- Keep `loops()` out of editor parsing pipelines that serialize the expanded AST back to source Markdown.
- Parsing costs scale with expanded output; use the built-in limits for user-generated pages.
- Source highlighting and editor completions need separate `::for` registration.

## Known upstream TypeScript limitation

Some Comark releases' declarations reference `markdown-it` types that are not included in their published dependencies. Importing `comark-loops` can therefore fail declaration checking with `TS2307` when `skipLibCheck` is disabled. This also occurs when importing Comark directly; runtime parsing and rendering are unaffected.

Consumers can install `@types/markdown-it` as a development dependency or enable `skipLibCheck`. The standalone `comark-loops/core` entry point does not import Comark types and passes declaration checking without either workaround.

## Development

```sh
bun install
bun run check
bun run bench
```

`bun run bench` compares expansion speed with the published 0.1.0 and 0.1.1 builds. All source uses TypeScript and Comark's public plugin API. CI runs type-checking, build, unit, compatibility and Comark renderer tests.

## License

MIT. Inspired by [Comark PR #415](https://github.com/comarkdown/comark/pull/415) and its documented behavior, but implemented independently.
