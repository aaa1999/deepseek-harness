/** Worker protocol decoding and provider admission failures carry stable names and codes. */
import { PassThrough } from 'node:stream'
import { Context } from '@deepseek-ai/cordis'
import type { SubprocessHandle, SubprocessOutcome } from '@deepseek-ai/dsh-subprocess'
import { expect, it } from 'vitest'
import { Config } from '../src/config.ts'
import { VoiceSynthesisProviderError } from '../src/download-error.ts'
import { readReady, readSynthesis, TtsWorker, VoiceSynthesisInputError } from '../src/synthesizer.ts'

const audio = Buffer.alloc(64).toString('base64')
const synthesized = { audio, audioSeconds: 1, synthesisSeconds: 0.5 }
const startFailed = { name: 'VoiceSynthesisProviderError', code: 'SYNTHESIS_WORKER_START_FAILED' }

function replied(status: number, value: unknown): Response {
  return new Response(JSON.stringify(value), { status })
}

/** The value `run` throws synchronously, or undefined when it returns; for asserting `name` and `code`. */
function thrown(run: () => void): unknown {
  try { run() } catch (error) { return error }
  return undefined
}

/** A spawned worker whose stdout is `stdout`, which has exited with `done` and collected `stderr`. */
function handle(stdout: PassThrough | undefined, done: Promise<SubprocessOutcome> = new Promise<never>(() => {}), stderr = ''): SubprocessHandle {
  return {
    stdin: undefined, stdout, stderr: undefined, control: undefined,
    collected: { stderr: { readFrom: () => ({ text: stderr, nextOffset: stderr.length, lossy: false }) } },
    done, terminate() {}, waitForExit: async () => true,
  }
}

it('returns a validated synthesis', async () => {
  expect(await readSynthesis(replied(200, synthesized), 4096, 1024))
    .toEqual({ audio: Buffer.from(audio, 'base64'), audioSeconds: 1, synthesisSeconds: 0.5 })
})

it('marks a request the worker rejected with 400 as invalid input', async () => {
  const reading = readSynthesis(replied(400, { error: 'Invalid synthesis text' }), 4096, 1024)
  await expect(reading).rejects.toThrow(VoiceSynthesisInputError)
  await expect(reading).rejects.toMatchObject({ name: 'VoiceSynthesisInputError', code: 'SYNTHESIS_INVALID_ARGUMENT' })
})

it('keeps the name and code of a typed worker failure', async () => {
  const reading = readSynthesis(replied(500, {
    error: 'Synthesizer produced no audio', name: 'VoiceSynthesisProviderError', code: 'SYNTHESIS_AUDIO_EMPTY',
  }), 4096, 1024)
  await expect(reading).rejects.toThrow(VoiceSynthesisProviderError)
  await expect(reading).rejects.toMatchObject({
    name: 'VoiceSynthesisProviderError', code: 'SYNTHESIS_AUDIO_EMPTY', message: 'Synthesizer produced no audio',
  })
})

it('reports an untyped or unrecognized worker failure as SYNTHESIS_WORKER_FAILED', async () => {
  const workerFailed = { name: 'VoiceSynthesisProviderError', code: 'SYNTHESIS_WORKER_FAILED' }
  for (const value of [{ error: 'model offline' }, { error: 'x', name: 'OtherError', code: 'SYNTHESIS_AUDIO_EMPTY' },
    { error: 'x', name: 'VoiceSynthesisProviderError', code: 'SYNTHESIS_NOT_A_CODE' }]) {
    await expect(readSynthesis(replied(500, value), 4096, 1024)).rejects.toMatchObject(workerFailed)
  }
  await expect(readSynthesis(new Response(null, { status: 500 }), 4096, 1024)).rejects.toMatchObject(workerFailed)
})

it('rejects a response that exceeds a bound or fails validation', async () => {
  await expect(readSynthesis(replied(200, synthesized), 64, 1024)).rejects.toMatchObject({ code: 'SYNTHESIS_OUTPUT_TOO_LARGE' })
  await expect(readSynthesis(replied(200, synthesized), 4096, 44)).rejects.toMatchObject({ code: 'SYNTHESIS_OUTPUT_TOO_LARGE' })
  await expect(readSynthesis(replied(200, { ...synthesized, audio: 'YWJ=' }), 4096, 1024))
    .rejects.toMatchObject({ code: 'SYNTHESIS_WORKER_FAILED' })
  await expect(readSynthesis(replied(200, { ...synthesized, audio: Buffer.from('RIFF').toString('base64') }), 4096, 1024))
    .rejects.toMatchObject({ code: 'SYNTHESIS_AUDIO_EMPTY' })
})

it('reads the readiness port and fails startup with SYNTHESIS_WORKER_START_FAILED', async () => {
  const ready = new PassThrough()
  const port = readReady(handle(ready), 1024, new AbortController().signal)
  ready.end('{"port":41000}\n')
  expect(await port).toBe(41000)

  await expect(readReady(handle(undefined), 1024, new AbortController().signal)).rejects.toMatchObject(startFailed)

  const oversized = new PassThrough()
  const limited = readReady(handle(oversized), 8, new AbortController().signal)
  oversized.end('{"port":41000}\n')
  await expect(limited).rejects.toMatchObject({ ...startFailed, message: 'Synthesis worker readiness exceeded its byte limit' })

  const malformed = new PassThrough()
  const invalid = readReady(handle(malformed), 1024, new AbortController().signal)
  malformed.end('not json\n')
  const error: unknown = await invalid.catch((failure: unknown) => failure)
  expect(error).toMatchObject({ ...startFailed, message: 'Invalid synthesis worker readiness' })
  expect((error as VoiceSynthesisProviderError).cause).toBeInstanceOf(SyntaxError)

  const exited = readReady(handle(new PassThrough(), Promise.resolve({ exitCode: 1, signal: null }), 'model missing'),
    1024, new AbortController().signal)
  await expect(exited).rejects.toMatchObject({ ...startFailed, message: 'Synthesis worker exited before readiness: model missing' })
})

it('rejects a wait cancelled without an Error reason as SYNTHESIS_CANCELLED', async () => {
  const controller = new AbortController()
  const waiting = readReady(handle(new PassThrough()), 1024, controller.signal)
  controller.abort('stop')
  await expect(waiting).rejects.toMatchObject({ name: 'VoiceSynthesisProviderError', code: 'SYNTHESIS_CANCELLED' })
})

it('rejects admission and calls after disposal with stable codes', async () => {
  const worker = new TtsWorker(new Context(), Config({ dataRoot: '/tmp/dsh-tts-admission', maxPending: 1, idleTimeoutMs: 0 }))
  const input = { text: '你好', language: 'auto' }
  try {
    expect(thrown(() => { worker.prepare({ downloadSource: 'https://mirror.example' }) }))
      .toMatchObject({ name: 'VoiceSynthesisProviderError', code: 'SYNTHESIS_INVALID_ARGUMENT' })
    const first = expect(worker.synthesize(input, new AbortController().signal)).rejects.toMatchObject({ code: 'SYNTHESIS_NOT_PREPARED' })
    const second = expect(worker.synthesize(input, new AbortController().signal)).rejects.toMatchObject({ code: 'SYNTHESIS_QUEUE_FULL' })
    await second
    await first
  } finally { await worker.dispose() }
  await expect(worker.synthesize(input, new AbortController().signal)).rejects.toMatchObject({
    name: 'VoiceSynthesisProviderError', code: 'SYNTHESIS_UNAVAILABLE', message: 'vits-melo provider disposed',
  })
})
