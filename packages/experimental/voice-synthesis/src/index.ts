/** Named synthesis providers with disposable registration and explicit routing. */
import { Context, Service, type Volatile } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { HarnessError } from '@deepseek-ai/dsh-error'
// Type-only: the `settings` service that persists `configure()` into this plugin's profile entry, and the Loader's
// entry and `loader/volatile-update` merges.
import type {} from '@deepseek-ai/dsh-settings'
import type {} from '@deepseek-ai/cordis-plugin-loader'
import type { VoiceSynthesizer, VoiceSynthesisOutput, VoiceSynthesisPreparationOptions, VoiceSynthesisProviderId, VoiceSynthesisProviderInfo, VoiceSynthesisRequest, VoiceSynthesisSelectionPatch, VoiceSynthesisSnapshot, VoiceSynthesisSpec } from './types.ts'

export type * from './types.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Experimental speech synthesis provider registry. */
    voiceSynthesis: VoiceSynthesis
  }
}

/** Live selection read before a synthesis starts; `configure()` writes it through the profile. */
export interface Config {
  /** Registered provider selected when the caller omits an id. */
  defaultProvider: Volatile<string>
  /** Provider language hint selected when the caller omits one. */
  language: Volatile<string>
}

interface Registration {
  readonly provider: VoiceSynthesizer
  readonly lifetime: AbortController
  readonly pending: Set<Promise<VoiceSynthesisOutput>>
  readonly unsubscribe: () => void
}

/** Closed list of the {@link VoiceSynthesisErrorCode} values. */
const VOICE_SYNTHESIS_ERROR_CODES = [
  'SYNTHESIS_UNAVAILABLE',
  'SYNTHESIS_PROVIDER_ALREADY_REGISTERED',
  'SYNTHESIS_PROVIDER_UNAVAILABLE',
  'SYNTHESIS_LANGUAGE_UNSUPPORTED',
  'SYNTHESIS_SETTINGS_UNAVAILABLE',
] as const

/**
 * Every {@link VoiceSynthesisError} code:
 * - `SYNTHESIS_UNAVAILABLE` — the service is disposed; load it again before calling.
 * - `SYNTHESIS_PROVIDER_ALREADY_REGISTERED` — another synthesizer holds the id; keep that registration or choose another id.
 * - `SYNTHESIS_PROVIDER_UNAVAILABLE` — no current registration matches the provider; select a registered id, or resolve
 *   the request again after a registration changes.
 * - `SYNTHESIS_LANGUAGE_UNSUPPORTED` — the selected provider rejects the language hint; choose one of its advertised languages.
 * - `SYNTHESIS_SETTINGS_UNAVAILABLE` — the settings service or this plugin's profile entry is absent, so the selection cannot
 *   be persisted.
 */
export type VoiceSynthesisErrorCode = typeof VOICE_SYNTHESIS_ERROR_CODES[number]

/**
 * Provider registration, selection, and persistence failure carrying a stable {@link VoiceSynthesisErrorCode}.
 * Service disposal and registration withdrawal pass it as the abort reason, so cancelled work rejects with it.
 */
export class VoiceSynthesisError extends HarnessError {
  override readonly code: VoiceSynthesisErrorCode

  /**
   * @param message - names the failed operation and the safe next step.
   * @param code - failure class.
   * @param options - standard `cause` chaining.
   */
  constructor(message: string, code: VoiceSynthesisErrorCode, options?: ErrorOptions) {
    super(message, code, options)
    this.name = 'VoiceSynthesisError'
    this.code = code
  }
}

/** Registry shared by all synthesis consumers in one Host composition. */
export default class VoiceSynthesis extends Service {
  static Config = z.object({
    defaultProvider: z.string().min(1).required().volatile(),
    language: z.string().min(1).default('auto').volatile(),
  })

  private readonly providers = new Map<VoiceSynthesisProviderId, Registration>()
  private readonly listeners = new Set<() => void>()
  private readonly lifetime = new AbortController()
  /** Profile-local entry id used by Settings; absent when the plugin was mounted without Loader. */
  private readonly entryId: string | undefined

  constructor(ctx: Context, private readonly config: Config) {
    super(ctx, 'voiceSynthesis')
    this.entryId = ctx.fiber.entry?.options.id
    ctx.on('loader/volatile-update', () => { this.changed() })
    ctx.effect(() => async () => {
      this.lifetime.abort(new VoiceSynthesisError('Speech synthesis service disposed', 'SYNTHESIS_UNAVAILABLE'))
      await Promise.all([...this.providers.values()].map(registration => this.remove(registration)))
      this.listeners.clear()
    })
  }

  /**
   * Register one synthesizer; duplicate ids fail without replacing the original.
   * @param provider - synthesizer owned by the contributing fiber.
   * @returns idempotent disposer which rejects admission, cancels, and joins accepted work.
   */
  register(provider: VoiceSynthesizer): () => Promise<void> {
    this.lifetime.signal.throwIfAborted()
    if (this.providers.has(provider.info.id)) {
      throw new VoiceSynthesisError(`Synthesis provider already registered: ${provider.info.id}`, 'SYNTHESIS_PROVIDER_ALREADY_REGISTERED')
    }
    const registration: Registration = { provider, lifetime: new AbortController(), pending: new Set(),
      unsubscribe: provider.preparation?.subscribe(() => { this.changed() }) ?? (() => {}) }
    this.providers.set(provider.info.id, registration)
    this.changed()
    return async () => { await this.remove(registration) }
  }

  private async remove(registration: Registration): Promise<void> {
    if (this.providers.get(registration.provider.info.id) !== registration) return
    this.providers.delete(registration.provider.info.id)
    registration.unsubscribe()
    this.changed()
    registration.lifetime.abort(new VoiceSynthesisError('Synthesis provider unloaded', 'SYNTHESIS_PROVIDER_UNAVAILABLE'))
    await Promise.allSettled(registration.pending)
  }

  /**
   * Read the current synthesizer roster.
   * @returns available provider facts in registration order.
   */
  listProviders(): readonly VoiceSynthesisProviderInfo[] {
    return [...this.providers.values()].map(({ provider }) => provider.info)
  }

  private changed(): void { for (const listener of this.listeners) listener() }

  /**
   * Observe complete readiness snapshots; a slow reader coalesces intermediate progress.
   * @param caller - observer lifetime, independent of any preparation task.
   * @returns an initial snapshot followed by the latest provider states.
   */
  async *follow(caller: AbortSignal): AsyncIterable<VoiceSynthesisSnapshot> {
    const signal = AbortSignal.any([caller, this.lifetime.signal])
    signal.throwIfAborted()
    let wake = Promise.withResolvers<undefined>()
    let changed = true
    const aborted = (): boolean => signal.aborted
    const notify = (): void => { changed = true; wake.resolve(undefined) }
    this.listeners.add(notify)
    signal.addEventListener('abort', notify, { once: true })
    try {
      while (!aborted()) {
        if (!changed) await wake.promise
        if (aborted()) break
        wake = Promise.withResolvers<undefined>(); changed = false
        yield this.snapshot()
      }
    } finally {
      this.listeners.delete(notify)
      signal.removeEventListener('abort', notify)
    }
  }

  /**
   * Read provider readiness and current user preferences together.
   * @returns one detached complete observation.
   */
  snapshot(): VoiceSynthesisSnapshot {
    return { providers: [...this.providers.values()].map(({ provider }) => ({ ...provider.info,
      preparation: provider.preparation?.snapshot() ?? { phase: 'ready' },
    })), selection: { providerId: this.config.defaultProvider.get() as VoiceSynthesisProviderId, language: this.config.language.get() } }
  }

  /**
   * Persist changed selection fields into this plugin's profile entry; the resulting language must be accepted by the selected provider.
   * @param patch - explicit provider or language changes.
   * @returns after the profile write and the live update it applies.
   */
  async configure(patch: VoiceSynthesisSelectionPatch): Promise<void> {
    const settings = this.ctx.get('settings')
    const entry = this.entryId
    if (settings === undefined || entry === undefined) {
      throw new VoiceSynthesisError('Synthesis selection requires the settings service and a profile entry', 'SYNTHESIS_SETTINGS_UNAVAILABLE')
    }
    const id = patch.providerId ?? this.config.defaultProvider.get() as VoiceSynthesisProviderId
    this.selectedProvider(id, patch.language ?? this.config.language.get())
    await settings.update(entry, { ...patch.providerId === undefined ? {} : { defaultProvider: patch.providerId },
      ...patch.language === undefined ? {} : { language: patch.language } })
  }

  private selectedProvider(id: VoiceSynthesisProviderId, language: string): VoiceSynthesizer {
    const registration = this.providers.get(id)
    if (!registration) throw new VoiceSynthesisError(`Synthesis provider is unavailable: ${id}`, 'SYNTHESIS_PROVIDER_UNAVAILABLE')
    if (!registration.provider.info.languages.includes(language)) {
      throw new VoiceSynthesisError(`Synthesis provider ${id} does not support language: ${language}`, 'SYNTHESIS_LANGUAGE_UNSUPPORTED')
    }
    return registration.provider
  }

  /**
   * Start or join provider-owned preparation.
   * @param id - exact registered provider identity.
   * @param options - task-local source selection validated by the provider.
   */
  prepare(id: VoiceSynthesisProviderId, options?: VoiceSynthesisPreparationOptions): void {
    const registration = this.providers.get(id)
    if (!registration) throw new VoiceSynthesisError(`Synthesis provider is unavailable: ${id}`, 'SYNTHESIS_PROVIDER_UNAVAILABLE')
    registration.provider.preparation?.prepare(options)
  }

  /**
   * Explicitly cancel provider preparation without tying it to a browser connection.
   * @param id - exact registered provider identity.
   * @returns after the preparation task settles.
   */
  async cancelPreparation(id: VoiceSynthesisProviderId): Promise<void> {
    const registration = this.providers.get(id)
    if (!registration) throw new VoiceSynthesisError(`Synthesis provider is unavailable: ${id}`, 'SYNTHESIS_PROVIDER_UNAVAILABLE')
    await registration.provider.preparation?.cancel()
  }

  /**
   * Apply composition defaults and capture the selected provider. Missing providers and unsupported languages fail explicitly.
   * @param request - text and optional selection.
   * @returns provider-pinned input for synthesize().
   */
  resolve(request: VoiceSynthesisRequest): VoiceSynthesisSpec {
    const id = request.providerId ?? this.config.defaultProvider.get() as VoiceSynthesisProviderId
    const language = request.language ?? this.config.language.get()
    return { provider: this.selectedProvider(id, language), text: request.text, language }
  }

  /**
   * Execute exactly the resolved provider; no fallback sends text elsewhere.
   * @param spec - resolved input; a withdrawn or replaced registration is rejected.
   * @param signal - caller cancellation.
   * @returns final audio after provider settlement.
   */
  async synthesize(spec: VoiceSynthesisSpec, signal: AbortSignal): Promise<VoiceSynthesisOutput> {
    signal.throwIfAborted()
    const registration = this.providers.get(spec.provider.info.id)
    if (registration?.provider !== spec.provider) {
      throw new VoiceSynthesisError('Resolved synthesis provider is no longer registered', 'SYNTHESIS_PROVIDER_UNAVAILABLE')
    }
    const combined = AbortSignal.any([signal, registration.lifetime.signal])
    const pending = Promise.resolve().then(() => {
      combined.throwIfAborted()
      return spec.provider.synthesize({ text: spec.text, language: spec.language }, combined)
    })
    registration.pending.add(pending)
    try {
      const result = await pending
      combined.throwIfAborted()
      return result
    } finally {
      registration.pending.delete(pending)
    }
  }
}
