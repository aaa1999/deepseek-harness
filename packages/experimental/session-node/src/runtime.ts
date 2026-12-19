/**
 * Runtime helpers shared by the service and the command plugin.
 *
 * Kept as its own module so both the host service bundle and the command
 * bundle import ONE copy of the error class and the id constructor (a single
 * `instanceof` identity across the two plugin rows).
 *
 * @module @deepseek-ai/dsh-session-node
 */

import { randomUUID } from 'node:crypto'
import { brandString } from '@deepseek-ai/dsh-brand'
import { HarnessError } from '@deepseek-ai/dsh-error'
import type { SessionNodeId } from './types.ts'

/** Mint a new session-node id. */
export function newSessionNodeId(): SessionNodeId {
  return brandString<SessionNodeId>(`node-${randomUUID()}`)
}

/** Stable error codes for rejected session-node operations. */
export type SessionNodeErrorCode =
  | 'SESSION_NODE_SESSION_NOT_FOUND'
  | 'SESSION_NODE_SESSION_UNAVAILABLE'
  | 'SESSION_NODE_INVALID_BOUNDARY'
  | 'SESSION_NODE_INVALID_INPUT'
  | 'SESSION_NODE_NOT_FOUND'
  | 'SESSION_NODE_STALE'
  | 'SESSION_NODE_FORK_FAILED'

/** Domain error for rejected session-node operations; carries a stable {@link SessionNodeErrorCode}. */
export class SessionNodeError extends HarnessError {
  override readonly code: SessionNodeErrorCode

  /**
   * @param message - names the rejected operation and the safe next step.
   * @param code - the precondition the operation failed on.
   * @param options - standard `cause` chaining.
   */
  constructor(message: string, code: SessionNodeErrorCode, options?: ErrorOptions) {
    super(message, code, options)
    this.name = 'SessionNodeError'
    this.code = code
  }
}
