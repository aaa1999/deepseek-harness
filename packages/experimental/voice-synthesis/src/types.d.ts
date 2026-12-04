/** Provider-neutral speech synthesis inputs and registration metadata. */
import type { Branded } from '@deepseek-ai/dsh-brand'
/** Configured identity of one synthesis provider. */
export type VoiceSynthesisProviderId = Branded<'VoiceSynthesisProviderId'>
/** Provider-specific planning estimates, not measured progress or guaranteed resource limits. */
export interface VoiceSynthesisSetupEstimate {
  readonly recommendedDiskBytes: number
  readonly expectedMemoryBytes: number
  readonly minimumMinutes: number
  readonly maximumMinutes: number
}
/** Public provider facts; credentials and filesystem paths are excluded. */
export interface VoiceSynthesisProviderInfo {
  readonly id: VoiceSynthesisProviderId
  readonly name: string
  readonly location: 'host-local' | 'cloud'
  /** Accepted language hints, including automatic detection when supported. */
  readonly languages: readonly string[]
  readonly setupEstimate?: VoiceSynthesisSetupEstimate
  /** Origins offered for an explicit preparation download; omitted or empty when no choice applies. */
  readonly downloadSources?: readonly string[]
}
/** Ordered resource-preparation operations understood by the synthesis UI. Providers omit operations they do not need. */
export type VoiceSynthesisPreparationStepKind = 'check' | 'model' | 'verify' | 'load'
/** One Host-owned operation; only its running state has a live elapsed clock. */
export interface VoiceSynthesisPreparationStep {
  readonly kind: VoiceSynthesisPreparationStepKind
  readonly status: 'pending' | 'running' | 'complete' | 'failed' | 'cancelled'
  readonly startedAt?: number
}
/** Safe download diagnostics for localized preparation guidance; URLs omit credentials and query strings. */
export interface VoiceSynthesisDownloadFailure {
  readonly resource: string
  readonly source: string
  readonly reason: 'network' | 'dns' | 'timeout' | 'certificate' | 'http' | 'integrity' | 'storage' | 'unknown'
  readonly code?: string
  readonly status?: number
}
/** Host-owned preparation state; byte totals describe downloads, never estimated installation percentages. */
export type VoiceSynthesisPreparationState = ({
  readonly phase: 'unprepared' | 'ready' | 'standby' | 'cancelled'
} | {
  readonly phase: 'downloading'
  readonly resource: string
  readonly completedBytes: number
  readonly totalBytes?: number
} | {
  readonly phase: 'checking' | 'loading' | 'waking' | 'cancelling'
  readonly startedAt: number
} | {
  readonly phase: 'failed'
  readonly message: string
  readonly download?: VoiceSynthesisDownloadFailure
}) & {
  readonly step?: VoiceSynthesisPreparationStepKind
  readonly steps?: readonly VoiceSynthesisPreparationStep[]
}
/** Provider facts and its current resource readiness; independent of plugin activation. */
export interface VoiceSynthesisProviderView extends VoiceSynthesisProviderInfo {
  readonly preparation: VoiceSynthesisPreparationState
}
/** Host-persisted default selection captured when a synthesis starts. */
export interface VoiceSynthesisSelection {
  readonly providerId: VoiceSynthesisProviderId
  readonly language: string
}
/** User intent updates only the preference fields explicitly changed. */
export interface VoiceSynthesisSelectionPatch {
  readonly providerId?: VoiceSynthesisProviderId
  readonly language?: string
}
/** One consistent provider roster and default-selection observation. */
export interface VoiceSynthesisSnapshot {
  readonly providers: readonly VoiceSynthesisProviderView[]
  readonly selection: VoiceSynthesisSelection
}
/** Download choice for one preparation task; omission keeps the provider's configured selection policy. */
export interface VoiceSynthesisPreparationOptions {
  /** One advertised origin; providers reject unavailable sources and use a manual choice without fallback. */
  readonly downloadSource?: string
}
/** Optional resource preparation controls. Providers without them are immediately usable. */
export interface VoiceSynthesisPreparation {
  /** @returns the latest Host-owned state. */
  snapshot(): VoiceSynthesisPreparationState
  /** @param listener - state invalidation callback. @returns subscription disposer. */
  subscribe(listener: () => void): () => void
  /**
     * Start or join the current preparation task; page and transport lifetimes do not own it.
     * @param options - task-local download selection; providers reject changing the source of active work.
     */
  prepare(options?: VoiceSynthesisPreparationOptions): void
  /** Cancel preparation. @returns after its resources settle. */
  cancel(): Promise<void>
}
/** Complete text to speak and an explicit language hint. */
export interface VoiceSynthesisInput {
  readonly text: string
  readonly language: string
}
/** Final synthesized audio; an empty buffer means nothing was produced. */
export interface VoiceSynthesisOutput {
  /** Canonical little-endian PCM16 WAV bytes. */
  readonly audio: Uint8Array
  readonly audioSeconds: number
  readonly synthesisSeconds: number
}
/** One replaceable synthesizer. It owns preparation, execution, and cancellation. */
export interface VoiceSynthesizer {
  readonly info: VoiceSynthesisProviderInfo
  readonly preparation?: VoiceSynthesisPreparation
  /**
     * Synthesize one text into WAV audio without submitting an Agent message.
     * @param input - text and language hint, borrowed until settlement.
     * @param signal - caller or registration cancellation; rejection follows resource cleanup.
     * @returns final audio and measured durations.
     */
  synthesize(input: VoiceSynthesisInput, signal: AbortSignal): Promise<VoiceSynthesisOutput>
}
/** Caller selection before composition defaults are resolved. */
export interface VoiceSynthesisRequest {
  readonly text: string
  readonly providerId?: VoiceSynthesisProviderId
  readonly language?: string
}
/** Resolved selection pins the exact registered provider, including its lifetime. */
export interface VoiceSynthesisSpec extends VoiceSynthesisInput {
  readonly provider: VoiceSynthesizer
}
//# sourceMappingURL=types.d.ts.map
