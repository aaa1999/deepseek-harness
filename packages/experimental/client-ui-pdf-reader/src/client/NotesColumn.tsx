/** The notes column: one card per text highlight and screenshot question. */
import { useMemo, useState, type ReactNode } from 'react'
import { MarkdownText, type MarkdownLabels } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ExplainKind, PdfAnnotation } from '@deepseek-ai/dsh-pdf-reader/types'
import type { ShotStream, TextStream } from './controller.ts'
import { COLOR_FILL, HIGHLIGHT_COLORS, type PdfReaderInjected } from './contract.ts'
import { NS } from './locales.ts'
import css from './reader.module.css'

/** Faces the notes column renders with. */
export type NotesProps = PropsLocale<typeof NS>
  & InjectFace<Pick<PdfReaderInjected, 'hooks' | 'retryTextAnnotation' | 'deleteAnnotation' | 'setAnnotationColor' | 'copyText'>>
  & {
    /** Page the reading column shows; other pages' cards stay dimmed as history. */
    readonly page: number
    /** Jump one annotation's page into view. */
    readonly locate: (id: string) => void
    /** Re-run one saved screenshot question with a fresh crop. */
    readonly retryShot: (id: string) => void
  }

/** One card's presentation: the saved annotation overlaid by its live stream. */
interface CardFace {
  readonly annotation?: PdfAnnotation
  readonly textStream?: TextStream
  readonly shotStream?: ShotStream
}

/** One answer row a card lists. */
interface ResultRow {
  readonly kind: ExplainKind | 'shot'
  readonly text: string
  readonly model: string
  readonly live: boolean
  readonly error: string | null
}

/** Kind label of one answer row. */
function kindLabel(kind: ResultRow['kind'], translate: string, explain: string, shot: string): string {
  if (kind === 'translate') return translate
  return kind === 'explain' ? explain : shot
}

/**
 * Answer rows a card lists: the live stream, above the saved text results when
 * there are any; else the saved text results, the saved shot answer, or none.
 * @param card - the card whose rows are built.
 * @returns the rows in display order.
 */
function rowsOf(card: CardFace): readonly ResultRow[] {
  const { annotation, textStream, shotStream } = card
  if (shotStream !== undefined) {
    return [{ kind: 'shot', text: shotStream.text, model: shotStream.model, live: true, error: shotStream.error }]
  }
  if (textStream !== undefined) {
    const live: ResultRow = { kind: textStream.kind, text: textStream.text, model: textStream.model, live: true, error: textStream.error }
    if (annotation === undefined || annotation.kind !== 'text' || annotation.results.length === 0) return [live]
    return [...annotation.results.map(result => ({ ...result, live: false, error: null })), live]
  }
  if (annotation !== undefined && annotation.kind === 'text') {
    return annotation.results.map(result => ({ ...result, live: false, error: null }))
  }
  if (annotation !== undefined && annotation.answer !== null) {
    return [{ kind: 'shot', text: annotation.answer.text, model: annotation.answer.model, live: false, error: null }]
  }
  return []
}

/**
 * Text the copy button copies: the live stream while one runs, else the newest
 * saved answer.
 * @param card - the card whose copy source is resolved.
 * @returns the answer text, or '' when the card holds none.
 */
function copySourceOf(card: CardFace): string {
  const { annotation, textStream, shotStream } = card
  if (shotStream?.text !== undefined && shotStream.text !== '') return shotStream.text
  if (textStream?.text !== undefined && textStream.text !== '') return textStream.text
  if (annotation?.kind === 'text') return annotation.results.at(-1)?.text ?? ''
  if (annotation !== undefined) return annotation.answer?.text ?? ''
  return ''
}

/**
 * The card's subject: the screenshot crop under its question, or the
 * highlighted quote.
 * @param isShot - whether the card is a screenshot question.
 * @param thumbnail - Host crop URL, or '' while the crop is pending.
 * @param question - the screenshot question, or '' when none was asked.
 * @param quote - the highlighted text.
 * @returns the subject element.
 */
function cardSubject(isShot: boolean, thumbnail: string, question: string, quote: string): ReactNode {
  if (!isShot) return <blockquote className={css.quote}>{quote}</blockquote>
  return <div className={css.shotCard}>
    {thumbnail !== ''
      ? <img className={css.shotImage} src={thumbnail} alt="" loading="lazy" />
      : <span className={css.shotPending} aria-hidden="true">✂</span>}
    {question !== '' ? <p className={css.shotQuestion}>{question}</p> : null}
  </div>
}

/**
 * The annotation cards of the open book, newest first: text cards show their
 * quote and treatments, shot cards show the crop thumbnail, the question, and
 * the streamed answer.
 * @param props - locale face, state hook, card actions, and the locate callback.
 * @returns the notes column.
 */
export function NotesColumn({
  useReader, page, locate, retryTextAnnotation, retryShot, deleteAnnotation, setAnnotationColor, copyText, t,
}: NotesProps) {
  const annotations = useReader(state => state.annotations)
  const streams = useReader(state => state.streams)
  const shots = useReader(state => state.shots)
  const [copied, setCopied] = useState('')
  const markdownLabels = useMemo<MarkdownLabels>(() => ({
    code: { copyLabel: t('copy'), copiedLabel: t('copied') },
    footnotes: t('footnotes'),
  }), [t])
  const cards = new Map<string, CardFace>()
  for (const annotation of [...annotations].reverse()) cards.set(annotation.id, { annotation })
  for (const [id, stream] of Object.entries(streams)) cards.set(id, { ...cards.get(id), textStream: stream })
  for (const [id, stream] of Object.entries(shots)) cards.set(id, { ...cards.get(id), shotStream: stream })
  const ordered = [...cards.entries()].sort((left, right) => {
    const recency = (card: CardFace): number => Math.max(
      card.annotation?.createdAt ?? 0,
      card.textStream?.startedAt ?? 0,
      card.shotStream?.startedAt ?? 0,
    )
    return recency(right[1]) - recency(left[1])
  })
  /** One answer row's text: its failure, the streaming placeholder, or the rendered answer. */
  const rowText = (row: ResultRow): ReactNode => {
    if (row.error !== null) return <p className={css.resultError}>{t('failed', { message: row.error })}</p>
    if (row.text === '' && row.live) return <p className={css.resultText}>{t('streaming')}</p>
    return <div className={css.resultText} data-pdf-result>
      <MarkdownText text={row.text} streaming={row.live} omitHtml variant="compact" labels={markdownLabels} />
    </div>
  }
  return <section className={css.notes} aria-label={t('notes')}>
    <h2 className={css.notesTitle}>{t('notes')}</h2>
    {ordered.length === 0 ? <p className={css.hint}>{t('notesEmpty')}</p> : null}
    {ordered.map(([id, card]) => {
      const annotation = card.annotation
      const isShot = annotation?.kind === 'shot' || (annotation === undefined && card.shotStream !== undefined)
      const rows = rowsOf(card)
      const copySource = copySourceOf(card)
      const thumbnail = card.shotStream?.imageUrl
        || (annotation !== undefined && annotation.kind === 'shot' ? annotation.imageUrl : '')
      const question = card.shotStream?.question
        ?? (annotation !== undefined && annotation.kind === 'shot' ? annotation.question : '')
      const annotationPage = annotation?.page ?? page
      return <article key={id} className={annotationPage === page ? css.card : `${css.card} ${css.cardPast}`}>
        {cardSubject(isShot, thumbnail, question, annotation?.kind === 'text' ? annotation.quote : '')}
        {!isShot && annotation?.kind === 'text'
          ? <div className={css.colorRow} role="group" aria-label={t('colorLabel')}>
            {HIGHLIGHT_COLORS.map(color => <button
              key={color}
              type="button"
              className={`${css.colorDot} ${(annotation.color ?? 'yellow') === color ? css.colorDotActive : ''}`}
              style={{ background: COLOR_FILL[color] }}
              aria-label={t('colorLabel')}
              aria-pressed={(annotation.color ?? 'yellow') === color}
              onClick={() => { setAnnotationColor(id, color) }}
            />)}
          </div>
          : null}
        {rows.map((row, index) => <div key={index} className={row.live ? css.resultLive : css.result}>
          <span className={css.resultKind}>{kindLabel(row.kind, t('translate'), t('explain'), t('shot'))}</span>
          {rowText(row)}
          {row.model !== '' ? <span className={css.resultModel}>{row.model}</span> : null}
        </div>)}
        {(card.textStream?.saving === true || card.shotStream?.saving === true) ? <p className={css.hint}>{t('saving')}</p> : null}
        <div className={css.cardActions}>
          {annotation !== undefined && <>
            <button type="button" onClick={() => { locate(annotation.id) }}>{t('locate')}</button>
            {annotation.kind === 'text'
              ? <button type="button" onClick={() => { retryTextAnnotation(id) }}>{t('regenerate')}</button>
              : <button type="button" onClick={() => { retryShot(id) }}>{t('regenerate')}</button>}
          </>}
          {copySource !== '' && <button type="button" onClick={() => {
            copyText(copySource)
            setCopied(id)
            setTimeout(() => { setCopied(current => current === id ? '' : current) }, 1500)
          }}>{copied === id ? t('copied') : t('copy')}</button>}
          {annotation !== undefined
            ? <button type="button" className={css.danger} onClick={() => { deleteAnnotation(id) }}>{t('delete')}</button> : null}
        </div>
      </article>
    })}
  </section>
}
