/** arXiv API retrieval: request, parse, deduplicate, and enforce the result limit. @module */

import { errorMessage } from '@deepseek-ai/dsh-error'
import { parseAtomFeed } from './atom.ts'
import { deduplicatePapers } from './dedup.ts'
import { ArxivReviewError } from './error.ts'
import { buildArxivQueryUrl } from './query.ts'
import type { ArxivQuery, ArxivSearchResult, SearchArxivOptions } from './types.ts'

/**
 * Search the arXiv API and return unique paper metadata within the requested limit.
 * @param query - search terms, optional filters, and the maximum number of papers.
 * @param options - fetch implementation and cancellation signal; defaults to global `fetch`.
 * @returns the deduplicated, limited papers, or an explicit zero-match statement with an empty list.
 * @throws {ArxivReviewError} typed network, HTTP, parse, or argument failures; failures never return partial results.
 */
export async function searchArxiv(
  query: ArxivQuery,
  options: SearchArxivOptions = {},
): Promise<ArxivSearchResult> {
  const requestUrl = buildArxivQueryUrl(query)
  const fetchImpl = options.fetch ?? globalThis.fetch
  const signal = options.signal
  const init: RequestInit = signal === undefined ? {} : { signal }

  let response: Response
  try {
    response = await fetchImpl(requestUrl.toString(), init)
  } catch (error) {
    throw networkFailure(requestUrl, error, signal)
  }

  if (!response.ok) {
    const status = response.statusText.length > 0
      ? `${response.status} ${response.statusText}`
      : String(response.status)
    throw new ArxivReviewError(
      `The arXiv API request failed with HTTP ${status}; retry the request later.`,
      'ARXIV_REVIEW_HTTP_ERROR',
    )
  }

  let xml: string
  try {
    xml = await response.text()
  } catch (error) {
    throw networkFailure(requestUrl, error, signal)
  }

  const papers = deduplicatePapers(parseAtomFeed(xml)).slice(0, query.limit)
  if (papers.length === 0) {
    return { papers: [], message: 'No arXiv papers matched the query.' }
  }
  return { papers }
}

function networkFailure(url: URL, error: unknown, signal: AbortSignal | undefined): ArxivReviewError {
  if (signal?.aborted) throw error
  return new ArxivReviewError(
    `Could not reach the arXiv API at ${url.host}: ${errorMessage(error)}. Check network connectivity and retry.`,
    'ARXIV_REVIEW_NETWORK_FAILED',
    { cause: error },
  )
}
