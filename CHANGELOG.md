# Changelog

## 0.1.2

A drop-in update for 0.1.1. With default options, documents expand as in 0.1.1, including error messages, with three exceptions:

- `:each="props.<name>"` inside a component, when the `props` option has no `<name>`, now reads the component's prop instead of rendering empty. A non-array prop now throws `::for each must resolve to an array, null, or undefined`, as any other non-array collection does.
- Paths with non-identifier segments, such as `data.groups.0`, now resolve instead of throwing `Invalid ::for each path` or `Invalid ::for key path`, or being left unresolved in alias bindings.
- A raw HTML `<template name="empty">` or `<template name="default">` inside a loop is now kept as content instead of being used as the loop's slot.

The additions bring back 0.1.0's separate alias namespace, component-prop collections and wider path segments as general options, without duplicating the renderer. Unlike 0.1.0, bindings to the `props` option outside loops are still left for the renderer.

### Added

- `aliasRoot` option. The default, `'props'`, keeps 0.1.1's `props.<alias>`. Any other identifier, such as `'loop'`, gives loop aliases their own namespace: `loop.<alias>` is always resolved during expansion (missing aliases become `undefined`), and `props.*` is never shadowed. Code written for 0.1.0's `loop.*` syntax works with `aliasRoot: 'loop'`.
- `:each="props.<name>"` reads the enclosing component's props, following the renderer scoping of Comark 0.9: the nearest ancestor with own attributes other than `$`, named slot templates inheriting their parent's scope, `:` values JSON-parsed or read as paths against the scope above, `:x="props"` forwarding a whole scope, and the renderer's unsafe-value and URL filters. On Comark 0.7 and 0.8, whose renderers filter fewer values, a loop can skip a value the renderer still shows. Keys are resolved lazily, only when such a collection is used. With the default `aliasRoot`, the `props` option still takes precedence, as in 0.1.1.
- Path segments follow Comark's `get()`: array indexes, percent-encoded names and non-identifier keys (`data.groups.0`, `data.Customer%20List`, `loop.row.col-1`) are accepted in collections, alias bindings and `key` paths. Whitespace, empty segments and `__proto__`, `prototype` and `constructor` are still rejected, and only own data properties are read.
- `expandDocument` is exported as an alias of `expandLoops`.

### Fixed

- A raw HTML `<template>` is no longer picked as a loop's `#default` or `#empty` slot.
- Raw HTML and comment subtrees, and every node's `$` metadata, are copied instead of shared with the input document.

### Changed

- The `comark` peer range is now `>=0.7.0 <0.10.0`. Tested with Comark 0.7.0, 0.8.1 and 0.9.2.
