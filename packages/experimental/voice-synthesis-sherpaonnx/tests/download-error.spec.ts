/** Download failure classification exposes safe categories without raw causes. */
import { HarnessError } from '@deepseek-ai/dsh-error'
import type { VoiceSynthesisDownloadFailure } from '@deepseek-ai/dsh-voice-synthesis/types'
import { expect, it } from 'vitest'
import {
  classifyDownloadFailure, VoiceSynthesisDownloadError, VoiceSynthesisProviderError,
} from '../src/download-error.ts'

it('classifies recognized network causes', () => {
  expect(classifyDownloadFailure(Object.assign(new Error('x'), { code: 'ENOTFOUND' }))).toEqual({ reason: 'dns', code: 'ENOTFOUND' })
  expect(classifyDownloadFailure(Object.assign(new Error('x'), { code: 'ECONNRESET' }))).toEqual({ reason: 'network', code: 'ECONNRESET' })
  expect(classifyDownloadFailure(Object.assign(new Error('x'), { code: 'ENOSPC' }))).toEqual({ reason: 'storage', code: 'ENOSPC' })
  expect(classifyDownloadFailure(new Error('plain'))).toEqual({ reason: 'unknown' })
  // A provider code names a failure class, not an errno, so classification leaves it unknown.
  expect(classifyDownloadFailure(new VoiceSynthesisProviderError('not a regular file', 'SYNTHESIS_MODEL_CORRUPT')))
    .toEqual({ reason: 'unknown' })
})

it('publishes only structured diagnostics', () => {
  const failure = new VoiceSynthesisDownloadError({ resource: 'model.onnx', source: 'https://hf-mirror.com', reason: 'http', status: 403 })
  expect(failure.download).toEqual({ resource: 'model.onnx', source: 'https://hf-mirror.com', reason: 'http', status: 403 })
  expect(failure.message).toContain('HTTP 403')
})

it('codes a provider failure and keeps its cause', () => {
  const cause = new Error('spawn tar ENOENT')
  const failure = new VoiceSynthesisProviderError('Unable to extract synthesis model: spawn tar ENOENT', 'SYNTHESIS_EXTRACT_FAILED',
    { cause })
  expect(failure).toBeInstanceOf(HarnessError)
  expect(failure).toMatchObject({ name: 'VoiceSynthesisProviderError', code: 'SYNTHESIS_EXTRACT_FAILED' })
  expect(failure.cause).toBe(cause)
})

it('derives the download code from the reason and keeps the raw cause private', () => {
  const codes = {
    network: 'SYNTHESIS_DOWNLOAD_NETWORK', dns: 'SYNTHESIS_DOWNLOAD_DNS', timeout: 'SYNTHESIS_DOWNLOAD_TIMEOUT',
    certificate: 'SYNTHESIS_DOWNLOAD_CERTIFICATE', http: 'SYNTHESIS_DOWNLOAD_HTTP',
    integrity: 'SYNTHESIS_DOWNLOAD_INTEGRITY', storage: 'SYNTHESIS_DOWNLOAD_STORAGE', unknown: 'SYNTHESIS_DOWNLOAD_UNKNOWN',
  }
  const cause = new Error('GET https://user:secret@host/model?signature=1')
  for (const [reason, code] of Object.entries(codes) as [VoiceSynthesisDownloadFailure['reason'], string][]) {
    const failure = new VoiceSynthesisDownloadError({ resource: 'model.onnx', source: 'https://hf-mirror.com', reason }, { cause })
    expect(failure).toBeInstanceOf(HarnessError)
    expect(failure).toBeInstanceOf(VoiceSynthesisProviderError)
    expect(failure).toMatchObject({ name: 'VoiceSynthesisDownloadError', code })
    expect(failure.cause).toBe(cause)
    expect(failure.message).not.toContain('secret')
  }
})
