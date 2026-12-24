/**
 * Browser-safe failure vocabulary and model catalog values of the configuration
 * surfaces this package serves. The redacted views live with their seam in
 * `@deepseek-ai/dsh-settings/types`, whose Cordis event declarations already
 * register that file for the Client compilation face.
 *
 * @module @deepseek-ai/dsh-api-settings-controller/types
 */

import type { AuxiliarySlotDescriptor } from '@deepseek-ai/dsh-auxiliary-model/types'
import type { LlmModelBadge } from '@deepseek-ai/dsh-llm/types'

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface RemoteErrorDetailsMap {
    /**
     * Every seam refusal that is not a stale write: an unregistered or malformed
     * namespace, a read-only provider, schema validation, storage.
     */
    'settings/rejected': { readonly ns: string }
    /**
     * The stored revision moved after the caller read it. Its own outcome rather
     * than an invalid request: the caller must re-read and re-apply.
     */
    'settings/conflict': { readonly ns: string; readonly expected: number; readonly actual: number }
    /**
     * The provider refused a valid credential write, for example because the
     * stored document no longer parses. The details name only the reference,
     * never the value.
     */
    'credential/rejected': { readonly ref: string }
    /** Default-model initialization cannot inspect configured provider API keys. */
    'models/provider-credentials-unavailable': Record<string, never>
    /** The account provider lists no model to save as the default. */
    'models/provider-models-unavailable': { readonly provider: string }
  }
}

/** Confirmation that the settings document was handed to the native editor. */
export interface SettingsDocumentOpenValue {
  readonly opened: true
}

/** One adapter-owned reasoning effort for an exact model route. */
export interface ModelReasoningEffort {
  readonly id: string
  readonly name: string
  readonly description?: string
}

/** Selectable reasoning metadata for one exact model route. */
export interface ModelReasoning {
  readonly efforts: readonly ModelReasoningEffort[]
  readonly defaultEffort?: string
}

/** One model displayed inside its provider group. */
export interface ModelCatalogModel {
  readonly id: string
  readonly name: string
  readonly description?: string
  readonly reasoning?: ModelReasoning
  /** Provider-authored label shown beside the name; display data only. */
  readonly badge?: LlmModelBadge
}

/** One stored key slot of a provider route's reference series. */
export interface ModelProviderKeySlot {
  /** Credential reference the slot stores its key under. */
  readonly ref: string
  /** Provider-masked preview of the stored key; absent when the provider offers none. */
  readonly masked?: string
}

/**
 * One provider route's key-slot state, for switching the route's key from the
 * model picker. A route resolves keys through one reference at a time, so the
 * slots are alternatives the picker offers beside the route's models; a switch
 * rewrites the profile field named here and reaches the next request.
 */
export interface ModelProviderKeySlots {
  /** Where a switch writes `apiKeyEnv`: the route profile's settings address. */
  readonly settingsNs: string
  /** Path from the namespace root to the route's profile. */
  readonly settingsPath: readonly string[]
  /** The reference the route resolves keys through now. */
  readonly activeRef: string
  /** Stored slots of the route's series (the active reference plus `_2`..`_9`), series order. */
  readonly slots: readonly ModelProviderKeySlot[]
}

/** One provider and its successfully loaded model catalog. */
export interface ModelProviderGroup {
  readonly id: string
  readonly name: string
  readonly models: readonly ModelCatalogModel[]
  /** The route's key-slot state; absent while no slot of its series is stored. */
  readonly keys?: ModelProviderKeySlots
}

/** One provider whose model catalog lookup failed. */
export interface ModelCatalogFailure {
  readonly id: string
  readonly name: string
  readonly message: string
}

/** Exact model route saved as the deployment default. */
export interface ModelCatalogSelection {
  readonly provider: string
  readonly model: string
  readonly reasoningEffort?: string
}

/** Host-generation model catalog and the default used by unconfigured Sessions. */
export interface ModelCatalog {
  readonly default: ModelCatalogSelection
  /** Tasks that offer model selection in this profile. Absent without the auxiliary service. */
  readonly auxiliarySlots?: readonly AuxiliarySlotDescriptor[]
  /** Automatic selection for these listings, 'primary' for fallback, or null when discovery failed. */
  readonly auxiliaryAutomatic?: ModelCatalogSelection | 'primary' | null
  /** Provider routes with at least one currently available catalog model. */
  readonly routableProviders: readonly string[]
  readonly groups: readonly ModelProviderGroup[]
  readonly failures: readonly ModelCatalogFailure[]
}
