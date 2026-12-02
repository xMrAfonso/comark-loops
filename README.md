# comark-loops

Repeat Markdown and components with `::for` in [Comark](https://comark.dev).

```md
::for{:each="data.people" item="person"}
## {{ props.person.name }}

#empty
No people yet.
::
```

Loops are expanded into ordinary Comark nodes while the document is parsed, so any Comark renderer (Vue, React, HTML, and others) can display the result. There is no loop component to register and no framework dependency.

## Install

```sh
npm install comark-loops
# or
pnpm add comark-loops
# or
yarn add comark-loops
# or
bun add comark-loops
```

Requires Comark `0.7`, `0.8` or `0.9` as a peer dependency.

## Usage

Add `loops()` to your parser plugins, along with Comark's `binding()` plugin for `{{ }}` expressions:

```ts
import { parseMarkdown } from 'comark'
import binding from 'comark/plugins/binding'
import { loops } from 'comark-loops'

const data = {
  people: [{ name: 'Ada' }, { name: 'Grace' }],
}

const source = `::for{:each="data.people" item="person"}
## {{ props.person.name }}
::`

const document = await parseMarkdown(source, {
  plugins: [binding(), loops({ data })],
})
```

To render, register the renderer's `Binding` component and give it the same `data`. Comark's HTML renderer parses the Markdown itself, so it also takes the same plugins:

```ts
import { renderHtml } from '@comark/html'
import { Binding } from '@comark/html/plugins/binding'

const html = await renderHtml(source, {
  plugins: [binding(), loops({ data })],
  components: { Binding },
  data,
})
```

### Without the plugin

`expandLoops()` expands an already parsed document. It returns a new document and leaves the input untouched, so you can keep the unexpanded document and expand it again whenever data changes:

```ts
import { expandLoops } from 'comark-loops/core'

const template = await parseMarkdown(source, { plugins: [binding()] })

let document = expandLoops(template, { data })

data.people.push({ name: 'Lin' })
document = expandLoops(template, { data })
```

`comark-loops/core` does not import Comark at runtime.

## Writing loops

| Attribute | Default | Description |
| --- | --- | --- |
| `:each` | | The collection: a path such as `data.people`, or a JSON array such as `'["a", "b"]'`. Also accepted as `each`. |
| `item` | `item` | Name for the current item. |
| `index` | | Optional name for the zero-based index. |
| `key` | | Optional item property path whose values must be present and unique. |

```md
::for{:each="data.people" item="person" index="i"}
- {{ props.i }}: {{ props.person.name }}
::
```

Inside the loop, the item and index are available as `props.<name>`. They also work in component attributes, keeping their types:

```md
::for{:each="data.people" item="person"}
:::person-card{:person="props.person" :active="props.person.active"}
:::
::
```

### Collections

A collection path starts with one of these roots, or with your custom [`aliasRoot`](#aliasroot):

| Root | Reads from |
| --- | --- |
| `data` | The `data` option. |
| `frontmatter` | The document's frontmatter. |
| `meta` | The document's metadata. |
| `props` | Loop items, the enclosing component's props, or the `props` option. See [Component props](#component-props). |

Paths are split on dots. Segments can be array indexes, encoded names or any other text without whitespace, for example `data.groups.0.members`, `data.Customer%20List` or `props.row.col-1`. Expressions, function calls and bracket notation are not supported; compute derived collections in your application.

An empty array, `null` or missing collection renders the `#empty` slot, or nothing if there is none. Any other non-array value throws.

### Slots

| Slot | Renders |
| --- | --- |
| `#empty` | When the collection is empty or missing. |
| `#default` | As the loop body. Optional: content outside named slots is the body otherwise. |

In Markdown, write slots as `#empty` and `#default`. A raw HTML `<template>` tag is content, not a slot. If you build the AST yourself, a slot is a `template` node named with `name`, `#name` or `v-slot:name`.

### Nested loops

Add a colon for each level of nesting. Outer items stay available, and reusing a name shadows it in the inner loop:

```md
::for{:each="data.teams" item="team"}
## {{ props.team.name }}

:::for{:each="props.team.members" item="member"}
- {{ props.member.name }} ({{ props.team.name }})

#empty
No members.
:::
::
```

### Key validation

`key` is optional data validation. With `key="id"`, expansion throws `Duplicate ::for key: <value>` if two items share an `id`, and `Missing or invalid ::for key: id` if an item has no string or number `id`. Nested paths such as `key="profile.id"` work too. Keys don't change the output or preserve component state between renders.

## Component props

A loop inside a component can iterate over that component's props:

```md
::team-card{:members="data.people"}
:::for{:each="props.members" item="person"}
- {{ props.person.name }}
:::
::
```

`props.<name>` refers to the same value Comark's renderer would give `{{ props.<name> }}` at that position:

- The props come from the nearest enclosing element that has attributes (other than Comark's internal `$`).
- Named slot templates (`#footer`, `v-slot:footer`) use their parent component's props.
- `:` attributes are read as JSON, or otherwise as a path into `data`, `frontmatter`, `meta` or the props above that element. `className` is available as `class`. (Vue turns a component's `class` into a string, so inside its named slots `{{ props.class }}` shows a string while `:each="props.class"` still sees the original array.)
- A component can pass on all of its props at once, as in `:outer="props"`; `props.outer.members` then reads `members` from the outer component.
- Values the renderer discards, such as objects containing a `template` or `innerHTML` key or bound URLs with a `javascript:` scheme, are skipped in the same way.
- Outside any component, `props` is the `props` option.
- Comark's Vue renderer sets its own `key` on every element, so don't use a prop named `key` as a collection.

The `props` option exists only during expansion: renderers never receive it. Use it to supply collections; ordinary bindings such as `{{ props.title }}` are still resolved by the renderer, which doesn't know these values.

By default, `:each="props.<name>"` is looked up in this order:

1. A loop item or index with that name.
2. The `props` option.
3. The enclosing component's props.

With a custom `aliasRoot`, loop items are no longer under `props`, and the lookup follows the renderer: the props of the nearest enclosing element with attributes are used, and the `props` option applies only when there is no such element.

These rules follow the component renderers of Comark 0.9, such as `@comark/vue`. Comark 0.7 and 0.8 filter fewer values, so there a loop may skip a prop value (for example, an array of objects with a `template` key) that the renderer still shows. Comark's HTML renderer builds props more simply: it doesn't read `:` attributes as JSON, doesn't expose `className` as `class`, doesn't drop objects with unsafe keys, and gives named slot templates their own props. With the HTML renderer, path attributes such as `:members="data.people"` outside named slots behave the same.

## Options

```ts
loops({
  data: { people: [] },
  props: { roster: [] },
  aliasRoot: 'props',
  maxIterations: 1000,
  maxDepth: 12,
  maxNodes: 20000,
})
```

| Option | Default | Description |
| --- | --- | --- |
| `data` | `{}` | Data for collections. Pass the same object to the renderer. |
| `props` | `{}` | Props for collections. See [Component props](#component-props) for how they combine with component props. |
| `aliasRoot` | `'props'` | Where loop items and indexes are available. See below. |
| `maxIterations` | `1000` | Total iterations across all loops in a document. |
| `maxDepth` | `12` | Maximum number of nested loops. |
| `maxNodes` | `20000` | Maximum number of output nodes, including text and raw HTML. |

`expandLoops()` takes the same options.

### `aliasRoot`

By default, loop items share the `props` namespace with component props, and an item hides a prop with the same name. To keep them apart, choose another name:

```ts
loops({ data, aliasRoot: 'loop' })
```

```md
::for{:each="data.groups" item="group"}
## {{ loop.group.name }}

:::for{:each="loop.group.members" item="person"}
::::person-card{:person="loop.person" :avatar="loop.person.image"}
::::
:::
::
```

With a custom root:

- Items and indexes are available only under that root (`loop.<name>` here). A name that isn't defined resolves to `undefined`.
- `props.*` always means component props, or the `props` option outside components.
- The root must be an identifier other than `data`, `frontmatter`, `meta`, `__proto__`, `prototype` or `constructor`.

### Limits

Limits must be positive safe integers; `0` does not disable them. Exceeding a limit throws instead of truncating the output. Each expansion starts with a fresh budget.

## Security

- Paths into `data`, `frontmatter`, `meta`, the `props` option and loop items read own data properties only. Getters are never run, prototypes are never followed, and `__proto__`, `prototype` and `constructor` are not accessible.
- Item and index names must match `[A-Za-z_$][A-Za-z0-9_$]*`, must differ, and cannot be `__proto__`, `prototype` or `constructor`.
- Loop values bound to URL attributes (`href`, `src`, `action` and similar) are dropped unless they use `http`, `https`, `mailto` or `tel`, or no scheme at all. `innerHTML`, `textContent` and `dangerouslySetInnerHTML` attributes are removed from expanded elements.
- This is not a full sanitizer. For untrusted content, add Comark's `security()` plugin after `loops()`:

```ts
import security from 'comark/plugins/security'

const plugins = [binding(), loops({ data }), security()]
```

Plugins that provide collections or metadata should run before `loops()`; plugins that inspect the expanded output should run after it. Expansion decides which element supplies `props` before `security()` runs, so if `security()` removes every attribute from an element, loops inside it still read that element's props, while the renderer no longer does.

## How it works

`loops()` runs in Comark's `post` parser hook. It repeats each loop body for every item, fills in bindings that refer to loop items, and replaces the `::for` node with the result. Every other binding, such as `{{ data.title }}`, is left for the renderer to resolve as usual. The only other change to attributes is removing the HTML-injection attributes listed under [Security](#security). Your Markdown source is never changed.

Things to keep in mind:

- Expansion happens once per parse. When loop data changes, parse again or call `expandLoops()` on the unexpanded document.
- Keep `loops()` out of editor pipelines that turn the AST back into Markdown, or the `::for` directives will be lost.
- The contents of raw HTML and comments are copied as written; loops inside them are not expanded.
- Editor completions and syntax highlighting for `::for` need separate registration.

## TypeScript

Some Comark releases reference `markdown-it` types without depending on them, which can cause `TS2307` errors when `skipLibCheck` is off. Install `@types/markdown-it` as a dev dependency or enable `skipLibCheck`. The `comark-loops/core` entry doesn't import Comark types and is unaffected.

## Development

The package works with any package manager. Working on this repository requires [Bun](https://bun.sh):

```sh
bun install
bun run check   # typecheck, build and tests
bun run bench   # expansion benchmarks
```

## License

[MIT](./LICENSE)
