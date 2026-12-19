/** Local provider failures with stable codes; download failures expose only safe, structured diagnostics to clients. */
import type { VoiceSynthesisDownloadFailure } from '@deepseek-ai/dsh-voice-synthesis/types'
import { HarnessError } from '@deepseek-ai/dsh-error'
import { TimeoutReason } from '@deepseek-ai/dsh-timeout'

type FailureKind = Pick<VoiceSynthesisDownloadFailure, 'reason' | 'code'>

const codes: readonly [VoiceSynthesisDownloadFailure['reason'], RegExp][] = [
  ['dns', /^(ENOTFOUND|EAI_AGAIN)$/],
  ['timeout', /^(ETIMEDOUT|ERR_SOCKET_CONNECTION_TIMEOUT|UND_ERR_(CONNECT|HEADERS|BODY)_TIMEOUT)$/],
  ['certificate', /^(CERT_[A-Z_]+|ERR_TLS_CERT_ALTNAME_INVALID|DEPTH_ZERO_SELF_SIGNED_CERT|SELF_SIGNED_CERT_IN_CHAIN|UNABLE_TO_VERIFY_LEAF_SIGNATURE|UNABLE_TO_GET_ISSUER_CERT_LOCALLY)$/],
  ['storage', /^(ENOSPC|EDQUOT|EACCES|EPERM|EROFS)$/],
  ['network', /^(ECONNREFUSED|ECONNRESET|ENETUNREACH|EHOSTUNREACH|EPIPE|UND_ERR_SOCKET)$/],
]

/**
 * Inspect native fetch causes, including aggregate connection attempts, without publishing their messages.
 * @param failure - error received from the network or filesystem.
 * @returns an actionable category and recognized diagnostic code, or a generic failure.
 */
export function classifyDownloadFailure(failure: unknown): FailureKind {
  const pending: unknown[] = [failure], visited = new Set<Error>()
  let reason: VoiceSynthesisDownloadFailure['reason'] = 'unknown'
  while (pending.length > 0) {
    const error = pending.shift()
    if (!(error instanceof Error) || visited.has(error)) continue
    visited.add(error)
    if (error instanceof TimeoutReason || error.name === 'TimeoutError') return { reason: 'timeout' }
    if ('code' in error && typeof error.code === 'string') {
      for (const [kind, pattern] of codes) if (pattern.test(error.code)) return { reason: kind, code: error.code }
    }
    if (error instanceof TypeError && error.message === 'fetch failed') reason = 'network'
    pending.push(error.cause)
    if (error instanceof AggregateError) {
      const causes: readonly unknown[] = error.errors
      pending.push(...causes)
    }
  }
  return { reason }
}

/**
 * Every {@link VoiceSynthesisProviderError} code:
 * - `SYNTHESIS_INVALID_ARGUMENT` — a configured path is not absolute, or `prepare()` named a download source that is not
 *   advertised; correct the configuration or the option.
 * - `SYNTHESIS_PLATFORM_UNSUPPORTED` — this platform has no local synthesizer build; select another provider.
 * - `SYNTHESIS_MODEL_CORRUPT` — a cached runtime file is not a regular file, or the model files are missing or fail
 *   verification after extraction; remove the cache and prepare again, or supply `modelDirectory`.
 * - `SYNTHESIS_EXTRACT_FAILED` — the platform `tar` could not start or exited unsuccessfully; the message carries the
 *   spawn error or exit code. Repair `tar`, or supply `modelDirectory`.
 * - `SYNTHESIS_DOWNLOAD_NETWORK` — the origin could not be reached; check the connection or try another source.
 * - `SYNTHESIS_DOWNLOAD_DNS` — the origin's name could not be resolved; check the DNS configuration or try another source.
 * - `SYNTHESIS_DOWNLOAD_TIMEOUT` — the download exceeded its deadline or the connection timed out; retry or try another
 *   source.
 * - `SYNTHESIS_DOWNLOAD_CERTIFICATE` — TLS validation of the origin failed; repair the trust store or try another source.
 * - `SYNTHESIS_DOWNLOAD_HTTP` — the origin answered with a non-success status; the message carries the status.
 * - `SYNTHESIS_DOWNLOAD_INTEGRITY` — the downloaded bytes did not match the pinned size and SHA-256 hash; that source is
 *   refused.
 * - `SYNTHESIS_DOWNLOAD_STORAGE` — the local filesystem refused or could not store the file; free space or repair the
 *   permissions.
 * - `SYNTHESIS_DOWNLOAD_UNKNOWN` — the download failed for a reason the provider cannot classify; the raw cause stays
 *   local.
 * - `SYNTHESIS_PREPARATION_CONFLICT` — a preparation task with a different download source is active; cancel it before
 *   changing the source.
 * - `SYNTHESIS_CANCELLED` — the caller cancelled the operation; stop without retrying.
 * - `SYNTHESIS_QUEUE_FULL` — `maxPending` syntheses are admitted; retry after one completes.
 * - `SYNTHESIS_NOT_PREPARED` — the local synthesizer is not prepared; call `prepare()` and wait for readiness.
 * - `SYNTHESIS_WORKER_START_FAILED` — the worker process published no valid readiness; the message carries its stderr or
 *   the malformed readiness frame.
 * - `SYNTHESIS_WORKER_FAILED` — the worker failed a synthesis or returned a response that fails validation; it restarts
 *   on the next synthesis.
 * - `SYNTHESIS_OUTPUT_TOO_LARGE` — the worker's response or audio exceeded `maxResponseBytes` or `maxAudioBytes`;
 *   shorten the text or raise the bound.
 * - `SYNTHESIS_AUDIO_EMPTY` — the worker produced no audio for the text.
 * - `SYNTHESIS_UNAVAILABLE` — the provider is disposed; load it again before calling.
 */
export const VOICE_SYNTHESIS_PROVIDER_ERROR_CODES = [
  'SYNTHESIS_INVALID_ARGUMENT',
  'SYNTHESIS_PLATFORM_UNSUPPORTED',
  'SYNTHESIS_MODEL_CORRUPT',
  'SYNTHESIS_EXTRACT_FAILED',
  'SYNTHESIS_DOWNLOAD_NETWORK',
  'SYNTHESIS_DOWNLOAD_DNS',
  'SYNTHESIS_DOWNLOAD_TIMEOUT',
  'SYNTHESIS_DOWNLOAD_CERTIFICATE',
  'SYNTHESIS_DOWNLOAD_HTTP',
  'SYNTHESIS_DOWNLOAD_INTEGRITY',
  'SYNTHESIS_DOWNLOAD_STORAGE',
  'SYNTHESIS_DOWNLOAD_UNKNOWN',
  'SYNTHESIS_PREPARATION_CONFLICT',
  'SYNTHESIS_CANCELLED',
  'SYNTHESIS_QUEUE_FULL',
  'SYNTHESIS_NOT_PREPARED',
  'SYNTHESIS_WORKER_START_FAILED',
  'SYNTHESIS_WORKER_FAILED',
  'SYNTHESIS_OUTPUT_TOO_LARGE',
  'SYNTHESIS_AUDIO_EMPTY',
  'SYNTHESIS_UNAVAILABLE',
] as const

/** One code from {@link VOICE_SYNTHESIS_PROVIDER_ERROR_CODES}. */
export type VoiceSynthesisProviderErrorCode = typeof VOICE_SYNTHESIS_PROVIDER_ERROR_CODES[number]

/**
 * Failure of the local vits-melo provider, carrying a stable {@link VoiceSynthesisProviderErrorCode}.
 * Preparation publishes `message`; provider disposal and cancelled preparation pass it as the abort reason.
 */
export class VoiceSynthesisProviderError extends HarnessError {
  override readonly code: VoiceSynthesisProviderErrorCode

  /**
   * @param message - names the failed operation and the safe next step.
   * @param code - failure class.
   * @param options - standard `cause` chaining.
   */
  constructor(message: string, code: VoiceSynthesisProviderErrorCode, options?: ErrorOptions) {
    super(message, code, options)
    this.name = 'VoiceSynthesisProviderError'
    this.code = code
  }
}

/** `SYNTHESIS_DOWNLOAD_*` code for each {@link VoiceSynthesisDownloadFailure['reason']}. */
const downloadCodes = {
  network: 'SYNTHESIS_DOWNLOAD_NETWORK',
  dns: 'SYNTHESIS_DOWNLOAD_DNS',
  timeout: 'SYNTHESIS_DOWNLOAD_TIMEOUT',
  certificate: 'SYNTHESIS_DOWNLOAD_CERTIFICATE',
  http: 'SYNTHESIS_DOWNLOAD_HTTP',
  integrity: 'SYNTHESIS_DOWNLOAD_INTEGRITY',
  storage: 'SYNTHESIS_DOWNLOAD_STORAGE',
  unknown: 'SYNTHESIS_DOWNLOAD_UNKNOWN',
} as const satisfies Record<VoiceSynthesisDownloadFailure['reason'], VoiceSynthesisDownloadErrorCode>

/** One of the `SYNTHESIS_DOWNLOAD_*` codes; {@link VoiceSynthesisDownloadFailure['reason']} selects it. */
export type VoiceSynthesisDownloadErrorCode = Extract<VoiceSynthesisProviderErrorCode, `SYNTHESIS_DOWNLOAD_${string}`>

/**
 * A download preparation error whose public details exclude raw causes, credentials, signed URLs and local paths.
 * `code` is the {@link VoiceSynthesisDownloadErrorCode} that `download.reason` selects.
 */
export class VoiceSynthesisDownloadError extends VoiceSynthesisProviderError {
  override readonly code: VoiceSynthesisDownloadErrorCode

  /**
   * @param download - safe public diagnostics; `reason` selects the code.
   * @param options - standard `cause` chaining; the raw failure stays local.
   */
  constructor(readonly download: VoiceSynthesisDownloadFailure, options?: ErrorOptions) {
    super(`Unable to prepare ${download.resource} from ${download.source}: ${download.reason}${download.code ? ` (${download.code})` : ''}${download.status === undefined ? '' : ` (HTTP ${download.status})`}`,
      downloadCodes[download.reason], options)
    this.name = 'VoiceSynthesisDownloadError'
    this.code = downloadCodes[download.reason]
  }
}
