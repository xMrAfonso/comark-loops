/**
 * Framework-independent expansion of Comark's parsed AST.
 *
 * Unlike render-time structural hooks, this operates at parse time. It deliberately
 * does not impersonate Comark's Vue / React renderer internals: only loop aliases
 * are rewritten, and every other binding is left for the renderer to resolve.
 */
export type LoopNode = string | [string | null, Record<string, unknown>, ...LoopNode[]]
export interface LoopDocument {
  nodes: LoopNode[]
  frontmatter: Record<string, unknown>
  meta: Record<string, unknown>
}
export interface LoopsOptions {
  /** Renderer data. Pass the same object to the renderer. */
  data?: Record<string, unknown>
  /**
   * Props for collections. Used at document level, and with the default `aliasRoot`
   * also checked before the enclosing component's props.
   */
  props?: Record<string, unknown>
  /**
   * Root under which loop aliases are bound (default: `'props'`).
   *
   * With `'props'`, aliases are read as `props.<alias>` and shadow other props,
   * matching Comark's proposed native `::for`. Any other identifier, such as
   * `'loop'`, gives aliases their own namespace (`loop.<alias>`); `props.*` then
   * only means component or root props, and a missing alias resolves to `undefined`.
   */
  aliasRoot?: string
  /** Maximum total loop iterations per document (default: 1000). */
  maxIterations?: number
  /** Maximum nested loop depth (default: 12). */
  maxDepth?: number
  /** Maximum expanded AST nodes (default: 20000). */
  maxNodes?: number
}
type Dict = Record<string, unknown>
type Element = [string | null, Dict, ...LoopNode[]]
const FORBIDDEN = new Set(['__proto__', 'prototype', 'constructor'])
const IDENTIFIER = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/
const RENDER_ROOTS = new Set(['data', 'frontmatter', 'meta'])
// Segments follow Comark's `get()`: split on dots. Unlike `get()`, whitespace and
// empty segments are rejected, so array indexes and encoded names are accepted.
const SEGMENT = /^[^\s.]+$/
const URL_KEYS = new Set(['href', 'src', 'xlink:href', 'action', 'formaction'])
const DANGEROUS_PROPS = new Set(['innerhtml', 'dangerouslysetinnerhtml', 'textcontent'])

/**
 * One frame of the explicit expansion stack. Element frames double as the lexical
 * props scope for their children, so no extra objects are allocated for scoping.
 */
type Frame = {
  nodes: LoopNode[]
  index: number
  output: LoopNode[]
  aliases: Dict
  depth: number
  /** Nearest enclosing props scope (a frame whose `attrs` define it), or null at document level. */
  scope: Frame | null
  /** Rewritten attributes of the element whose children this frame walks, when they define a scope. */
  attrs?: Dict
  /** The scope enclosing this one, set together with `attrs`. */
  outer?: Frame | null
  /** True when `nodes` are children of an element, so named templates are slots. */
  inElement: boolean
  /** Lazily filled cache of resolved scope props. */
  cache?: Map<string, unknown>
  /** Iteration state, present on loop frames only. */
  loop?: IterationState
}
type IterationState = {
  items: unknown[]
  body: LoopNode[]
  itemName: string
  indexName: string | undefined
  keyPath: string[] | undefined
  keys: Set<string | number>
}
type Context = {
  data: Dict
  frontmatter: Dict
  meta: Dict
  props: Dict
  /** Alias namespace root. */
  aliasRoot: string
  /** True when aliases share the `props` root (the default). */
  sharedProps: boolean
  usedIterations: number
  usedNodes: number
  limits: { maxIterations: number; maxDepth: number; maxNodes: number }
}
function checkLimit(value: number | undefined, fallback: number, name: string): number {
  if (value === undefined) return fallback
  if (!Number.isSafeInteger(value) || value < 1) throw new Error(`${name} must be a positive safe integer`)
  return value
}
function checkAliasRoot(value: string | undefined): string {
  if (value === undefined) return 'props'
  if (typeof value !== 'string' || !IDENTIFIER.test(value) || FORBIDDEN.has(value) || RENDER_ROOTS.has(value))
    throw new Error(`aliasRoot must be an identifier other than data, frontmatter or meta: ${String(value)}`)
  return value
}
function isRecord(value: unknown): value is Dict {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
function isRawHtml(attrs: Dict): boolean {
  return isRecord(attrs.$) && attrs.$.html === 1
}
function readOwn(value: unknown, key: string): unknown {
  if (FORBIDDEN.has(key) || (typeof value !== 'object' || value === null)) return undefined
  // Own data properties only. Do not execute user-controlled getters.
  const descriptor = Object.getOwnPropertyDescriptor(value, key)
  return descriptor && 'value' in descriptor ? descriptor.value : undefined
}
function readPath(value: unknown, parts: string[], from: number): unknown {
  for (let i = from; i < parts.length && value !== undefined; i++) value = readOwn(value, parts[i])
  return value
}
/** Split a binding path into segments, or return undefined when it is not one this plugin reads. */
function splitPath(path: string, ctx: Context): string[] | undefined {
  const parts = path.split('.')
  if (parts.length < 2) return undefined
  const root = parts[0]
  if (root !== 'props' && root !== ctx.aliasRoot && !RENDER_ROOTS.has(root)) return undefined
  for (let i = 1; i < parts.length; i++) if (!SEGMENT.test(parts[i])) return undefined
  return parts
}
/** Resolve a loop-alias binding. Only these are rewritten during expansion. */
function resolveAlias(parts: string[], frame: Frame, ctx: Context): { matched: boolean; value: unknown } {
  if (parts[0] !== ctx.aliasRoot) return { matched: false, value: undefined }
  const first = parts[1]
  if (ctx.sharedProps) {
    // Loop aliases take precedence over enclosing component props (as in PR #415).
    if (FORBIDDEN.has(first) || !Object.hasOwn(frame.aliases, first)) return { matched: false, value: undefined }
  }
  // A dedicated alias root is never seen by the renderer, so missing aliases become undefined.
  return { matched: true, value: readPath(readOwn(frame.aliases, first), parts, 2) }
}

/**
 * Comark's component renderers scope `props` to the nearest ancestor element with
 * any own attributes besides `$`. Its values are the resolved attributes: `:`
 * values JSON-parsed, falling back to a path read against the scope above it, and
 * `className` exposed as `class`. Named slot templates inherit their parent's scope.
 * Values are resolved on demand, one key at a time, and cached on the scope frame.
 */
function scopeProp(scope: Frame | null, name: string, ctx: Context): unknown {
  if (scope === null) return readOwn(ctx.props, name)
  if (FORBIDDEN.has(name) || DANGEROUS_PROPS.has(name.toLowerCase())) return undefined
  const cache = scope.cache ??= new Map()
  if (cache.has(name)) return cache.get(name)
  let found: string | undefined
  for (const key of Object.keys(scope.attrs!)) {
    if (key === '$') continue
    const bare = key.charCodeAt(0) === 58 ? key.slice(1) : key
    if ((bare === 'className' ? 'class' : bare) === name) found = key
  }
  let value: unknown
  if (found !== undefined) {
    const raw = readOwn(scope.attrs, found)
    value = raw
    if (found.charCodeAt(0) === 58 && typeof raw === 'string') {
      try { value = JSON.parse(raw) } catch { value = renderPath(raw, scope.outer!, ctx) }
      if (URL_KEYS.has(name.toLowerCase()) && typeof value === 'string' && !safeUrl(value)) value = undefined
    }
  }
  cache.set(name, value)
  return value
}
/** Comark's `get(renderData, path)` with own-property reads, for the scope above an element. */
function renderPath(path: string, scope: Frame | null, ctx: Context): unknown {
  const parts = path.split('.')
  const root = parts[0]
  if (root === 'props') {
    // A bare `props` (the whole scope object) is not materialized; only keys are.
    if (parts.length === 1) return undefined
    return readPath(scopeProp(scope, parts[1], ctx), parts, 2)
  }
  if (!RENDER_ROOTS.has(root)) return undefined
  return readPath(ctx[root as 'data'], parts, 1)
}
function collection(value: unknown, frame: Frame, ctx: Context): unknown {
  if (typeof value !== 'string') return value
  const source = value.trim()
  if (source.startsWith('[')) {
    try { return JSON.parse(source) } catch { /* invalid collection handled below */ }
  }
  const parts = splitPath(source, ctx)
  if (!parts) throw new Error(`Invalid ::for each path: ${source}`)
  const alias = resolveAlias(parts, frame, ctx)
  if (alias.matched) return alias.value
  const root = parts[0]
  if (root !== 'props') return readPath(ctx[root as 'data'], parts, 1)
  const name = parts[1]
  // With shared props, the `props` option wins and enclosing scopes are a fallback.
  // Otherwise the renderer's rule applies: the nearest scope, or the option at document level.
  const value0 = ctx.sharedProps && Object.hasOwn(ctx.props, name)
    ? readOwn(ctx.props, name)
    : scopeProp(frame.scope, name, ctx)
  return readPath(value0, parts, 2)
}
function alias(value: unknown, name: string, fallback?: string): string | undefined {
  if (value === undefined || value === null || value === '') return fallback
  if (typeof value !== 'string' || !IDENTIFIER.test(value) || FORBIDDEN.has(value))
    throw new Error(`Invalid ::for ${name} alias: ${String(value)}`)
  return value
}
function slotName(attrs: Dict): string | undefined {
  if (typeof attrs.name === 'string') return attrs.name
  for (const key of Object.keys(attrs)) {
    if (key.startsWith('#')) return key.slice(1)
    if (key.startsWith('v-slot:')) return key.slice(7)
  }
  return undefined
}
/** The renderer's slot test: a `name` or `v-slot:` attribute. */
function rendererSlot(attrs: Dict): boolean {
  if (attrs.name) return true
  for (const key of Object.keys(attrs)) if (key.startsWith('v-slot:')) return true
  return false
}
function hasOwnAttrs(attrs: Dict): boolean {
  // Rewritten attributes have a null prototype, so `for...in` only sees own keys.
  for (const key in attrs) if (key !== '$') return true
  return false
}
function branches(children: LoopNode[]): { main: LoopNode[]; empty: LoopNode[] } {
  const ordinary: LoopNode[] = []
  let defaultSlot: LoopNode[] | undefined
  let emptySlot: LoopNode[] | undefined
  for (const child of children) {
    // Authored raw HTML `<template>` is content, not a loop slot.
    if (Array.isArray(child) && child[0] === 'template' && !isRawHtml(child[1])) {
      const name = slotName(child[1])
      if (name === 'default') { defaultSlot = child.slice(2) as LoopNode[]; continue }
      if (name === 'empty') { emptySlot = child.slice(2) as LoopNode[]; continue }
    }
    ordinary.push(child)
  }
  return { main: defaultSlot ?? ordinary, empty: emptySlot ?? [] }
}
function track(ctx: Context): void {
  if (++ctx.usedNodes > ctx.limits.maxNodes) {
    throw new Error(`::for expansion exceeded maxNodes (${ctx.limits.maxNodes})`)
  }
}
function safeUrl(value: string): boolean {
  // Browsers ignore ASCII controls inside URL schemes; normalize before checking.
  const normalized = value.replace(/[\x00-\x20\x7f]/g, '')
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(normalized)?.[1]?.toLowerCase()
  return !scheme || ['http', 'https', 'mailto', 'tel'].includes(scheme)
}
function rewriteAttrs(attrs: Dict, frame: Frame, ctx: Context): Dict {
  const out: Dict = Object.create(null) as Dict
  for (const key of Object.keys(attrs)) {
    const value = attrs[key]
    if (key === '$') { out[key] = value; continue }
    const cleanKey = key.charCodeAt(0) === 58 ? key.slice(1) : key
    if (DANGEROUS_PROPS.has(cleanKey.toLowerCase())) continue
    if (cleanKey !== key && typeof value === 'string') {
      const parts = splitPath(value.trim(), ctx)
      const resolved = parts ? resolveAlias(parts, frame, ctx) : undefined
      if (resolved?.matched) {
        if (URL_KEYS.has(cleanKey.toLowerCase()) && (typeof resolved.value !== 'string' || !safeUrl(resolved.value))) continue
        out[cleanKey] = resolved.value
        continue
      }
    }
    out[key] = value
  }
  return out
}
/** Copy a preserved subtree (raw HTML or comment) so output never shares mutable nodes with input. */
function copyPreserved(children: LoopNode[], ctx: Context): LoopNode[] {
  const root: LoopNode[] = []
  const pending: Array<[LoopNode[], LoopNode[]]> = [[children, root]]
  while (pending.length > 0) {
    const [source, target] = pending.pop()!
    for (const node of source) {
      // Preserved descendants count toward maxNodes like any other output node.
      track(ctx)
      if (!Array.isArray(node)) { target.push(node); continue }
      const copy: Element = [node[0], { ...node[1] }]
      target.push(copy)
      if (node.length > 2) pending.push([node.slice(2) as LoopNode[], copy as LoopNode[]])
    }
  }
  return root
}
function keyParts(path: unknown): string[] | undefined {
  if (path === undefined) return undefined
  if (typeof path !== 'string') throw new Error('::for key must be a path string')
  const parts = path.split('.')
  if (!path || parts.some(part => !SEGMENT.test(part) || FORBIDDEN.has(part))) {
    throw new Error(`Invalid ::for key path: ${path}`)
  }
  return parts
}
function getKey(item: unknown, parts: string[]): string | number {
  const value = readPath(item, parts, 0)
  if (typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value))) return value
  throw new Error(`Missing or invalid ::for key: ${parts.join('.')}`)
}
function expandNodes(nodes: LoopNode[], ctx: Context): LoopNode[] {
  const output: LoopNode[] = []
  // Explicit frames keep AST depth and output width independent of the JS call stack.
  const pending: Frame[] = [{
    nodes, index: 0, output, aliases: Object.create(null) as Dict, depth: 0, scope: null, inElement: false,
  }]
  while (pending.length > 0) {
    const frame = pending[pending.length - 1]
    const state = frame.loop
    if (state) {
      if (frame.index === state.items.length) { pending.pop(); continue }
      const index = frame.index++
      const item = readOwn(state.items, String(index))
      if (state.keyPath) {
        const key = getKey(item, state.keyPath)
        if (state.keys.has(key)) throw new Error(`Duplicate ::for key: ${String(key)}`)
        state.keys.add(key)
      }
      const aliases = { ...frame.aliases, [state.itemName]: item, ...(state.indexName ? { [state.indexName]: index } : {}) }
      pending.push({
        nodes: state.body, index: 0, output: frame.output, aliases, depth: frame.depth,
        scope: frame.scope, inElement: frame.inElement,
      })
      continue
    }
    if (frame.index === frame.nodes.length) { pending.pop(); continue }
    const node = frame.nodes[frame.index++]
    const out = frame.output
    if (typeof node === 'string') { track(ctx); out.push(node); continue }
    const [tag, attrs] = node
    if (tag === 'for' && !isRawHtml(attrs)) {
      if (frame.depth >= ctx.limits.maxDepth) throw new Error(`::for nesting exceeded maxDepth (${ctx.limits.maxDepth})`)
      const raw = Object.hasOwn(attrs, ':each') ? attrs[':each'] : attrs.each
      const items = collection(raw, frame, ctx)
      const selected = branches(node.slice(2) as LoopNode[])
      // Aliases and key paths are validated even when the empty branch renders.
      const itemName = alias(attrs.item, 'item', 'item')!
      const indexName = alias(attrs.index, 'index')
      if (indexName === itemName) throw new Error('::for item and index aliases must differ')
      const keyPath = keyParts(attrs.key)
      if (items == null || (Array.isArray(items) && items.length === 0)) {
        pending.push({
          nodes: selected.empty, index: 0, output: out, aliases: frame.aliases, depth: frame.depth + 1,
          scope: frame.scope, inElement: frame.inElement,
        })
        continue
      }
      if (!Array.isArray(items)) throw new TypeError('::for each must resolve to an array, null, or undefined')
      if (ctx.usedIterations + items.length > ctx.limits.maxIterations)
        throw new Error(`::for expansion exceeded maxIterations (${ctx.limits.maxIterations})`)
      ctx.usedIterations += items.length
      pending.push({
        nodes: [], index: 0, output: out, aliases: frame.aliases, depth: frame.depth + 1,
        scope: frame.scope, inElement: frame.inElement,
        loop: { items, body: selected.main, itemName, indexName, keyPath, keys: new Set() },
      })
      continue
    }
    track(ctx)
    const nextAttrs = rewriteAttrs(attrs, frame, ctx)
    // Preserve comment content and authored raw HTML; don't interpret their subtree as directives.
    if (tag === null || isRawHtml(attrs)) {
      out.push([tag, nextAttrs, ...copyPreserved(node.slice(2) as LoopNode[], ctx)] as Element)
      continue
    }
    const element: Element = [tag, nextAttrs]
    out.push(element)
    if (node.length === 2) continue
    const isSlot = tag === 'template' && frame.inElement && rendererSlot(nextAttrs)
    const child: Frame = {
      nodes: node.slice(2) as LoopNode[], index: 0, output: element as LoopNode[], aliases: frame.aliases,
      depth: frame.depth, scope: frame.scope, inElement: true,
    }
    if (!isSlot && hasOwnAttrs(nextAttrs)) { child.attrs = nextAttrs; child.outer = frame.scope; child.scope = child }
    pending.push(child)
  }
  return output
}
/** Expand `::for` nodes from an already parsed Comark document without mutating it. */
export function expandLoops<T extends LoopDocument>(document: T, options: LoopsOptions = {}): T {
  const limits = {
    maxIterations: checkLimit(options.maxIterations, 1000, 'maxIterations'),
    maxDepth: checkLimit(options.maxDepth, 12, 'maxDepth'),
    maxNodes: checkLimit(options.maxNodes, 20000, 'maxNodes'),
  }
  const aliasRoot = checkAliasRoot(options.aliasRoot)
  const ctx: Context = {
    data: options.data ?? {}, frontmatter: document.frontmatter ?? {},
    meta: document.meta ?? {}, props: options.props ?? {},
    aliasRoot, sharedProps: aliasRoot === 'props',
    usedIterations: 0, usedNodes: 0, limits,
  }
  return { ...document, nodes: expandNodes(document.nodes, ctx) }
}
/** Alias of {@link expandLoops}. */
export const expandDocument = expandLoops
