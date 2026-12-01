import type { ComarkPlugin } from 'comark'
import { expandLoops } from './core.js'
import type { LoopsOptions } from './core.js'

export { expandLoops, expandDocument } from './core.js'
export type { LoopsOptions, LoopDocument, LoopNode } from './core.js'

/**
 * Comark parse-time plugin. Add `binding()` separately when using `{{ }}`.
 * Reparse the original source when data changes, then use any Comark renderer.
 */
export function loops(options: LoopsOptions = {}): ComarkPlugin {
  return {
    name: 'loops',
    post(state) {
      state.tree.nodes = expandLoops(state.tree, options).nodes as typeof state.tree.nodes
    },
  }
}
export default loops
