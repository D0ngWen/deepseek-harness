/** arXiv API retrieval: request, parse, deduplicate, and enforce the result limit. @module */

import { errorMessage } from '@deepseek-ai/dsh-error'
import { parseAtomFeed } from './atom.ts'
import { deduplicatePapers } from './dedup.ts'
import { ArxivReviewError } from './error.ts'
import { buildArxivQueryUrl } from './query.ts'
import type { ArxivQuery, ArxivSearchResult, SearchArxivOptions } from './types.ts'

const ARXIV_USER_AGENT = 'deepseek-harness/0.0.1 (+https://github.com/deepseek-ai)'

interface RequestCancellation {
  readonly signal: AbortSignal | undefined
  readonly timedOut: () => boolean
  readonly dispose: () => void
}

function requestCancellation(caller: AbortSignal | undefined, timeoutMs: number | undefined): RequestCancellation {
  if (timeoutMs === undefined) return { signal: caller, timedOut: () => false, dispose: () => {} }
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort(new ArxivReviewError(
      `arXiv API request timed out after ${timeoutMs / 1000} seconds`,
      'ARXIV_REVIEW_NETWORK_FAILED',
    ))
  }, timeoutMs)
  const onCallerAbort = (): void => { controller.abort(caller?.reason) }
  if (caller !== undefined) {
    if (caller.aborted) controller.abort(caller.reason)
    else caller.addEventListener('abort', onCallerAbort, { once: true })
  }
  return {
    signal: controller.signal,
    timedOut: () => timedOut,
    dispose: () => {
      clearTimeout(timer)
      caller?.removeEventListener('abort', onCallerAbort)
    },
  }
}

/**
 * Search the arXiv API and return unique paper metadata within the requested limit.
 * @param query - search terms, optional filters, and the maximum number of papers.
 * @param options - fetch implementation, timeout, limit cap, and cancellation signal; defaults to global `fetch`.
 * @returns the deduplicated, limited papers, or an explicit zero-match statement with an empty list.
 * @throws {ArxivReviewError} typed network, timeout, HTTP, parse, or argument failures; failures never return partial results.
 */
export async function searchArxiv(
  query: ArxivQuery,
  options: SearchArxivOptions = {},
): Promise<ArxivSearchResult> {
  if (options.maxLimit !== undefined && query.limit > options.maxLimit) {
    throw new ArxivReviewError(
      `Invalid arXiv query: limit must be at most ${options.maxLimit}, received ${query.limit}.`,
      'ARXIV_REVIEW_INVALID_ARGUMENT',
    )
  }
  const requestUrl = buildArxivQueryUrl(query)
  const fetchImpl = options.fetch ?? globalThis.fetch
  const callerSignal = options.signal
  const cancellation = requestCancellation(callerSignal, options.timeoutMs)
  const init: RequestInit = {
    headers: { 'user-agent': ARXIV_USER_AGENT },
    ...cancellation.signal === undefined ? {} : { signal: cancellation.signal },
  }

  try {
    let response: Response
    try {
      response = await fetchImpl(requestUrl.toString(), init)
    } catch (error) {
      throw networkFailure(requestUrl, error, callerSignal, cancellation, options.timeoutMs)
    }

    if (!response.ok) {
      const status = response.statusText.length > 0
        ? `${response.status} ${response.statusText}`
        : String(response.status)
      const retryHint = response.status === 429 || response.status === 503
        ? 'the service is rate limited or temporarily unavailable; wait and retry later'
        : 'retry the request later'
      throw new ArxivReviewError(
        `The arXiv API request failed with HTTP ${status}; ${retryHint}.`,
        'ARXIV_REVIEW_HTTP_ERROR',
      )
    }

    let xml: string
    try {
      xml = await response.text()
    } catch (error) {
      throw networkFailure(requestUrl, error, callerSignal, cancellation, options.timeoutMs)
    }

    const papers = deduplicatePapers(parseAtomFeed(xml)).slice(0, query.limit)
    if (papers.length === 0) {
      return { papers: [], message: 'No arXiv papers matched the query.' }
    }
    return { papers }
  } finally {
    cancellation.dispose()
  }
}

function networkFailure(
  url: URL,
  error: unknown,
  callerSignal: AbortSignal | undefined,
  cancellation: RequestCancellation,
  timeoutMs: number | undefined,
): ArxivReviewError {
  if (callerSignal?.aborted) throw error
  if (cancellation.timedOut()) {
    const timeout = timeoutMs === undefined ? '' : ` after ${timeoutMs / 1000} seconds`
    return new ArxivReviewError(
      `The arXiv API request at ${url.host} timed out${timeout}; retry the request.`,
      'ARXIV_REVIEW_NETWORK_FAILED',
      { cause: error },
    )
  }
  return new ArxivReviewError(
    `Could not reach the arXiv API at ${url.host}: ${errorMessage(error)}. Check network connectivity and retry.`,
    'ARXIV_REVIEW_NETWORK_FAILED',
    { cause: error },
  )
}
