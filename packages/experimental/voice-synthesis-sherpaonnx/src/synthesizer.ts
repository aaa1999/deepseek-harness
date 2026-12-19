/** One serial vits-melo worker with request-owned cancellation and idle reclamation. */
import { randomBytes } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import type { Context } from '@deepseek-ai/cordis'
import type { SubprocessHandle } from '@deepseek-ai/dsh-subprocess'
import type { VoiceSynthesisInput, VoiceSynthesisOutput, VoiceSynthesisPreparationOptions, VoiceSynthesisPreparationState, VoiceSynthesisPreparationStep, VoiceSynthesisPreparationStepKind } from '@deepseek-ai/dsh-voice-synthesis/types'
import { deadline } from '@deepseek-ai/dsh-timeout'
import { z } from 'zod'
import type { Config } from './config.ts'
import {
  VOICE_SYNTHESIS_PROVIDER_ERROR_CODES,
  VoiceSynthesisDownloadError,
  VoiceSynthesisProviderError,
} from './download-error.ts'
import { inspectRuntime, prepareRuntime, type RuntimePaths } from './runtime.ts'

const synthesisSchema = z.object({
  audio: z.string(), audioSeconds: z.number().nonnegative(), synthesisSeconds: z.number().nonnegative(),
}).strict()

/** Body of a failed worker response; `name` and `code` are present when the worker failed with a HarnessError. */
const failureSchema = z.object({
  error: z.string(), name: z.string().optional(), code: z.string().optional(),
})

/** A request the worker rejected as malformed; the worker stays warm for retries. */
export class VoiceSynthesisInputError extends VoiceSynthesisProviderError {
  override readonly code: 'SYNTHESIS_INVALID_ARGUMENT'

  /**
   * @param message - the worker's rejection text.
   * @param options - standard `cause` chaining.
   */
  constructor(message: string, options?: ErrorOptions) {
    super(message, 'SYNTHESIS_INVALID_ARGUMENT', options)
    this.name = 'VoiceSynthesisInputError'
    this.code = 'SYNTHESIS_INVALID_ARGUMENT'
  }
}

interface Worker {
  readonly handle: SubprocessHandle
  readonly url: string
  readonly token: string
  closed: boolean
}

/** Wait for a cancellable operation without losing ownership of its eventual settlement. */
function waitFor<T>(pending: Promise<T>, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const abort = (): void => {
      reject(signal.reason instanceof Error ? signal.reason
        : new VoiceSynthesisProviderError('Synthesis operation cancelled', 'SYNTHESIS_CANCELLED'))
    }
    signal.addEventListener('abort', abort, { once: true })
    void pending.then(resolve, reject).finally(() => { signal.removeEventListener('abort', abort) })
  })
}

/**
 * Read one bounded worker readiness frame and reject exit before readiness.
 * @param handle - newly spawned worker with piped stdout.
 * @param limit - maximum readiness bytes.
 * @param signal - startup deadline or caller cancellation.
 * @returns dynamically allocated loopback port.
 * @throws VoiceSynthesisProviderError with `SYNTHESIS_WORKER_START_FAILED` when stdout is missing, the frame is invalid
 *   or oversized, or the worker exits first.
 */
export async function readReady(handle: SubprocessHandle, limit: number, signal: AbortSignal): Promise<number> {
  if (!handle.stdout) throw new VoiceSynthesisProviderError('Synthesis worker stdout is unavailable', 'SYNTHESIS_WORKER_START_FAILED')
  signal.throwIfAborted()
  const stdout = handle.stdout
  let text = ''
  const pending = Promise.withResolvers<number>()
  const data = (chunk: Buffer): void => {
    text += chunk.toString('utf8')
    if (Buffer.byteLength(text) > limit) {
      pending.reject(new VoiceSynthesisProviderError('Synthesis worker readiness exceeded its byte limit',
        'SYNTHESIS_WORKER_START_FAILED'))
      return
    }
    const end = text.indexOf('\n')
    if (end < 0) return
    try {
      const value = z.object({ port: z.number().int().min(1).max(65535) }).strict().parse(JSON.parse(text.slice(0, end)))
      pending.resolve(value.port)
    } catch (error) {
      pending.reject(new VoiceSynthesisProviderError('Invalid synthesis worker readiness', 'SYNTHESIS_WORKER_START_FAILED',
        { cause: error }))
    }
  }
  stdout.on('data', data)
  stdout.on('error', pending.reject)
  void handle.done.then(() => {
    pending.reject(new VoiceSynthesisProviderError(
      `Synthesis worker exited before readiness: ${handle.collected.stderr?.readFrom(0).text}`, 'SYNTHESIS_WORKER_START_FAILED'))
  }, pending.reject)
  try { return await waitFor(pending.promise, signal) }
  finally { stdout.off('data', data); stdout.off('error', pending.reject); stdout.resume() }
}

/**
 * Rebuild the provider failure that the worker reported over loopback HTTP.
 * @param failure - decoded body of the failed worker response.
 * @returns the failure with the `name` and `code` the worker sent; every other body is `SYNTHESIS_WORKER_FAILED`.
 */
function workerFailure(failure: z.infer<typeof failureSchema>): VoiceSynthesisProviderError {
  const code = z.enum(VOICE_SYNTHESIS_PROVIDER_ERROR_CODES).safeParse(failure.code)
  if (failure.name === 'VoiceSynthesisProviderError' && code.success) {
    return new VoiceSynthesisProviderError(failure.error, code.data)
  }
  return new VoiceSynthesisProviderError(failure.error, 'SYNTHESIS_WORKER_FAILED')
}

/**
 * Decode a bounded worker HTTP response; malformed worker output fails the request.
 * @param response - private authenticated worker response.
 * @param limit - maximum bytes retained before JSON parsing.
 * @param maxAudioBytes - maximum accepted decoded audio bytes.
 * @returns validated final synthesis.
 * @throws VoiceSynthesisInputError for a request the worker rejected with status 400. Every other worker failure or
 *   invalid response throws VoiceSynthesisProviderError; a typed worker failure keeps its `code`.
 */
export async function readSynthesis(response: Response, limit: number, maxAudioBytes: number): Promise<VoiceSynthesisOutput> {
  if (!response.body) throw new VoiceSynthesisProviderError('Synthesis worker returned no response', 'SYNTHESIS_WORKER_FAILED')
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let length = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      length += value.length
      if (length > limit) {
        throw new VoiceSynthesisProviderError('Synthesis response exceeded its byte limit', 'SYNTHESIS_OUTPUT_TOO_LARGE')
      }
      chunks.push(value)
    }
  } finally {
    await reader.cancel()
    reader.releaseLock()
  }
  const value: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  if (!response.ok) {
    const failure = failureSchema.parse(value)
    if (response.status === 400) throw new VoiceSynthesisInputError(failure.error)
    throw workerFailure(failure)
  }
  const parsed = synthesisSchema.parse(value)
  const audio = Buffer.from(parsed.audio, 'base64')
  if (audio.toString('base64') !== parsed.audio) {
    throw new VoiceSynthesisProviderError('Audio must use canonical base64 encoding', 'SYNTHESIS_WORKER_FAILED')
  }
  if (audio.length > maxAudioBytes) {
    throw new VoiceSynthesisProviderError('Synthesized audio exceeds the configured byte limit', 'SYNTHESIS_OUTPUT_TOO_LARGE')
  }
  if (audio.length < 44) throw new VoiceSynthesisProviderError('Synthesized audio is empty', 'SYNTHESIS_AUDIO_EMPTY')
  return { audio, audioSeconds: parsed.audioSeconds, synthesisSeconds: parsed.synthesisSeconds }
}

/** Own one worker across syntheses, and join every accepted job on disposal. */
export class TtsWorker {
  private worker: Worker | undefined
  private tail: Promise<void> = Promise.resolve()
  private pending = 0
  private readonly lifetime = new AbortController()
  private idle: ReturnType<typeof setTimeout> | undefined
  private runtime: RuntimePaths | undefined
  private state: VoiceSynthesisPreparationState & { readonly steps: readonly VoiceSynthesisPreparationStep[] }
  private readonly listeners = new Set<() => void>()
  private lastProgressAt = 0
  /** Configured origins available for explicit downloads; offline deployments expose no choices. */
  readonly downloadSources: readonly string[]
  private preparing: { abort: AbortController; settled: Promise<void>; completed: boolean; downloadSource: string | undefined } | undefined

  constructor(private readonly ctx: Context, private readonly config: Config) {
    const origins = config.modelOrigin === undefined ? config.modelOrigins : [config.modelOrigin]
    this.downloadSources = config.modelDirectory !== undefined ? []
      : [...new Set(origins.map(origin => new URL(origin).origin))]
    const kinds: VoiceSynthesisPreparationStepKind[] = ['check']
    if (config.modelDirectory === undefined) kinds.push('model')
    kinds.push('verify', 'load')
    this.state = { phase: 'unprepared', steps: kinds.map(kind => ({ kind, status: 'pending' })) }
  }

  /**
   * Read preparation readiness.
   * @returns the current Host-owned state.
   */
  snapshot(): VoiceSynthesisPreparationState { return this.state }

  /**
   * Observe readiness.
   * @param listener - invalidation callback.
   * @returns subscription disposer.
   */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  private publish(state: VoiceSynthesisPreparationState): void {
    if (this.preparing && ['ready', 'standby', 'unprepared', 'failed', 'cancelled'].includes(state.phase)) {
      this.preparing.completed = true
    }
    const previous = this.state
    const steps = state.steps ?? previous.steps.map((item): VoiceSynthesisPreparationStep => {
      if (state.phase === 'ready') return { ...item, status: 'complete' }
      if (state.step === 'check' && item.kind !== 'check') return { kind: item.kind, status: 'pending' }
      if (state.step === item.kind) return item.status === 'running' ? item
        : { kind: item.kind, status: 'running', startedAt: Date.now() }
      if (item.status !== 'running') return item
      if (state.phase === 'standby') return { ...item, status: 'cancelled' }
      if (state.phase === 'failed' || state.phase === 'cancelled') return { ...item, status: state.phase }
      return state.step === undefined ? item : { ...item, status: 'complete' }
    })
    this.state = { ...state, steps }
    const now = performance.now()
    if (state.phase === 'downloading' && previous.phase === 'downloading' && state.resource === previous.resource
      && state.completedBytes !== state.totalBytes && now - this.lastProgressAt < this.config.progressIntervalMs) return
    this.lastProgressAt = now
    for (const listener of this.listeners) listener()
  }

  /** Inspect disk caches on activation; valid resources enter standby without starting a worker. */
  inspect(): void {
    this.runPreparation(async (signal) => {
      using inspection = deadline(signal, this.config.prepareTimeoutMs, 'SPEECH_PREPARE_TIMEOUT')
      this.publish({ phase: 'checking', step: 'check', startedAt: Date.now() })
      const runtime = await inspectRuntime(this.config, inspection.signal)
      inspection.signal.throwIfAborted()
      this.runtime = runtime
      this.publish({ phase: runtime ? 'standby' : 'unprepared', steps: this.state.steps.map(({ kind }) => ({ kind,
        status: kind === 'check' || runtime && kind !== 'load' ? 'complete' : 'pending',
      })) })
    })
  }

  /**
   * Start or join one Host-owned preparation task with a fixed download source.
   * @param options - omitted source uses deployment policy; a manual source must be advertised and disables fallback.
   * @throws VoiceSynthesisProviderError with `SYNTHESIS_INVALID_ARGUMENT` for a source that is not advertised, and with
   *   `SYNTHESIS_PREPARATION_CONFLICT` while a task with another source is active.
   */
  prepare(options: VoiceSynthesisPreparationOptions = {}): void {
    const source = options.downloadSource
    if (source !== undefined && !this.downloadSources.includes(source)) {
      throw new VoiceSynthesisProviderError('Synthesis download source is unavailable', 'SYNTHESIS_INVALID_ARGUMENT')
    }
    const config = source === undefined ? this.config : Object.assign({}, this.config, { modelOrigin: source })
    this.runPreparation(async (signal) => { await this.start(signal, config) }, source)
  }

  private runPreparation(run: (signal: AbortSignal) => Promise<void>, downloadSource?: string): void {
    if (this.preparing && this.preparing.downloadSource !== downloadSource) {
      throw new VoiceSynthesisProviderError('Cancel preparation before changing its download source', 'SYNTHESIS_PREPARATION_CONFLICT')
    }
    if (this.preparing || this.worker) return
    this.lifetime.signal.throwIfAborted()
    const abort = new AbortController()
    const task = { abort, settled: Promise.resolve(), completed: false, downloadSource }
    this.preparing = task
    task.settled = this.enqueue(run, abort.signal)
      .catch((error: unknown) => {
        if (this.lifetime.signal.aborted) return
        if (abort.signal.aborted) { this.publish({ phase: 'cancelled' }); return }
        this.publish({ phase: 'failed', message: error instanceof Error ? error.message : String(error),
          ...error instanceof VoiceSynthesisDownloadError ? { download: error.download } : {} })
      }).finally(() => { this.preparing = undefined })
  }

  /** Cancel unfinished preparation; completed readiness is retained. @returns after its queued or active work settles. */
  async cancel(): Promise<void> {
    const task = this.preparing
    if (!task) return
    if (!task.completed) {
      this.publish({ phase: 'cancelling', startedAt: Date.now() })
      task.abort.abort(new VoiceSynthesisProviderError('Synthesis preparation cancelled', 'SYNTHESIS_CANCELLED'))
    }
    await task.settled
  }

  /**
   * Queue one bounded synthesis; cancellation never leaves synthesis running after settlement.
   * Verified resources accept syntheses while the worker wakes; other preparation states reject without downloading.
   * @param input - complete text and language hint.
   * @param signal - caller cancellation.
   * @returns synthesized audio; cancelled waiting jobs never acquire the worker.
   * @throws VoiceSynthesisProviderError with `SYNTHESIS_NOT_PREPARED` while no verified resources are prepared, and with
   *   `SYNTHESIS_QUEUE_FULL` once `maxPending` syntheses are admitted.
   */
  async synthesize(input: VoiceSynthesisInput, signal: AbortSignal): Promise<VoiceSynthesisOutput> {
    return await this.enqueue(async combined => await this.execute(input, combined), signal)
  }

  private async enqueue<T>(run: (signal: AbortSignal) => Promise<T>, signal: AbortSignal): Promise<T> {
    const combined = AbortSignal.any([signal, this.lifetime.signal])
    combined.throwIfAborted()
    if (this.pending >= this.config.maxPending) throw new VoiceSynthesisProviderError('Synthesis queue is full', 'SYNTHESIS_QUEUE_FULL')
    clearTimeout(this.idle)
    this.pending++
    const job = this.tail.then(async () => {
      combined.throwIfAborted()
      return await run(combined)
    })
    this.tail = job.then(() => undefined, () => undefined).finally(() => {
      this.pending--
      if (this.pending === 0 && !this.lifetime.signal.aborted && this.config.idleTimeoutMs > 0) {
        this.idle = setTimeout(() => {
          this.tail = this.tail.then(async () => { await this.stop() })
          void this.tail.catch((error: unknown) => { this.ctx.logger.warn('Synthesis worker idle cleanup failed', error) })
        }, this.config.idleTimeoutMs)
      }
    })
    return await job
  }

  private async start(signal: AbortSignal, preparationConfig: Config = this.config): Promise<Worker> {
    if (this.worker?.closed) await this.stop()
    if (this.worker) return this.worker
    using setup = deadline(signal, this.config.prepareTimeoutMs, 'SPEECH_PREPARE_TIMEOUT')
    const cached = this.runtime !== undefined
    if (!cached) this.publish({ phase: 'checking', step: 'check', startedAt: Date.now() })
    const runtime = this.runtime ?? await prepareRuntime(this.ctx, preparationConfig, setup.signal, (state) => { this.publish(state) })
    this.runtime = runtime
    setup.signal.throwIfAborted()
    this.publish({ phase: cached ? 'waking' : 'loading', step: 'load', startedAt: Date.now() })
    await mkdir(this.config.dataRoot, { recursive: true })
    const token = randomBytes(32).toString('hex')
    const handle = this.ctx.subprocess.spawn({
      argv: [process.execPath, ...runtime.worker.endsWith('.ts') ? ['--import', import.meta.resolve('tsx/esm')] : [], runtime.worker, JSON.stringify(Object.assign({}, this.config, runtime))],
      cwd: this.config.dataRoot, graceMs: this.config.graceMs,
      env: { DSH_SPEECH_TOKEN: token, ELECTRON_RUN_AS_NODE: '1' },
      stdio: { stdin: 'ignore', stdout: 'pipe', stderr: { maxBytes: this.config.maxLogBytes } },
    })
    try {
      const port = await readReady(handle, this.config.maxLogBytes, setup.signal)
      const worker = { handle, url: `http://127.0.0.1:${port}`, token, closed: false }
      this.worker = worker
      this.publish({ phase: 'ready' })
      const exited = (): void => {
        if (!worker.closed) { worker.closed = true; this.publish({ phase: 'standby' }) }
      }
      void handle.done.then(exited, exited)
      return worker
    } catch (error) {
      handle.terminate()
      await handle.waitForExit()
      throw error
    }
  }

  private async execute(input: VoiceSynthesisInput, signal: AbortSignal): Promise<VoiceSynthesisOutput> {
    const phase = this.state.phase
    if (phase !== 'ready' && phase !== 'standby') {
      throw new VoiceSynthesisProviderError('Prepare the local synthesis provider before speaking', 'SYNTHESIS_NOT_PREPARED')
    }
    try {
      const worker = await this.start(signal)
      using call = deadline(signal, this.config.synthesisTimeoutMs, 'SPEECH_SYNTHESIS_TIMEOUT')
      const response = await fetch(`${worker.url}/synthesize`, {
        method: 'POST', headers: { authorization: `Bearer ${worker.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ text: input.text, language: input.language }), signal: call.signal,
      })
      const result = await readSynthesis(response, this.config.maxResponseBytes, this.config.maxAudioBytes).catch((error: unknown) => {
        call.signal.throwIfAborted()
        throw error
      })
      call.signal.throwIfAborted()
      return result
    } catch (error) {
      if (error instanceof VoiceSynthesisInputError) throw error
      await this.stop()
      this.publish({ phase: 'standby' })
      throw error
    }
  }

  private async stop(): Promise<void> {
    const worker = this.worker
    if (!worker) return
    worker.closed = true
    worker.handle.terminate()
    await worker.handle.waitForExit()
    this.worker = undefined
    this.publish({ phase: 'standby' })
  }

  /** Stop the local synthesizer. @returns after admission closes, queued jobs settle, and the managed worker exits. */
  async dispose(): Promise<void> {
    this.listeners.clear()
    this.lifetime.abort(new VoiceSynthesisProviderError('vits-melo provider disposed', 'SYNTHESIS_UNAVAILABLE'))
    clearTimeout(this.idle)
    try { await this.tail } finally { await this.stop() }
    await this.preparing?.settled
  }
}
