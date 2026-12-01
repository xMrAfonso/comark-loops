# Changelog

## 0.1.2

A drop-in update for 0.1.1. With default options, every document expands exactly as in 0.1.1, including error messages. The additions cover what 0.1.0 allowed, without duplicating the renderer.

### Added

- `aliasRoot` option. The default, `'props'`, keeps 0.1.1's `props.<alias>`. Any other identifier, such as `'loop'`, gives loop aliases their own namespace: `loop.<alias>` is always resolved during expansion (missing aliases become `undefined`), and `props.*` is never shadowed. Code written for 0.1.0's `loop.*` syntax works with `aliasRoot: 'loop'`.
- `:each="props.<name>"` reads the enclosing component's props, following Comark's renderer scoping: the nearest ancestor with own attributes other than `$`, named slot templates inheriting their parent's scope, `:` values JSON-parsed or read as paths against the scope above. Keys are resolved lazily, only when such a collection is used. With the default `aliasRoot`, the `props` option still takes precedence, as in 0.1.1.
- Path segments follow Comark's `get()`: array indexes, percent-encoded names and non-identifier keys (`data.groups.0`, `data.Customer%20List`, `loop.row.col-1`) are accepted in collections, alias bindings and `key` paths. Whitespace, empty segments and `__proto__`, `prototype` and `constructor` are still rejected, and only own data properties are read.
- `expandDocument` is exported again as an alias of `expandLoops`.

### Fixed

- A raw HTML `<template>` is no longer picked as a loop's `#default` or `#empty` slot.
- Raw HTML and comment subtrees are copied instead of shared with the input document.

### Changed

- The `comark` peer range is now `>=0.7.0 <0.10.0`. Tested with Comark 0.7.0, 0.8.1 and 0.9.2.
