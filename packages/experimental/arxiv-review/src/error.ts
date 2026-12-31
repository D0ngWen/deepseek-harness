/** Typed failures for deterministic arXiv retrieval. @module */

import { HarnessError } from '@deepseek-ai/dsh-error'

/**
 * Every {@link ArxivReviewError} code:
 * - `ARXIV_REVIEW_INVALID_ARGUMENT` — the query arguments violate a documented constraint; correct them and retry.
 * - `ARXIV_REVIEW_NETWORK_FAILED` — the arXiv API was unreachable or the response stream failed; check connectivity and retry.
 * - `ARXIV_REVIEW_HTTP_ERROR` — the arXiv API answered with a non-success HTTP status; retry later.
 * - `ARXIV_REVIEW_PARSE_FAILED` — the arXiv API response is not a valid Atom feed with complete entry metadata; no papers were produced.
 */
export const ARXIV_REVIEW_ERROR_CODES = [
  'ARXIV_REVIEW_INVALID_ARGUMENT',
  'ARXIV_REVIEW_NETWORK_FAILED',
  'ARXIV_REVIEW_HTTP_ERROR',
  'ARXIV_REVIEW_PARSE_FAILED',
] as const

/** One code from {@link ARXIV_REVIEW_ERROR_CODES}. */
export type ArxivReviewErrorCode = typeof ARXIV_REVIEW_ERROR_CODES[number]

/** arXiv retrieval failure carrying a stable {@link ArxivReviewErrorCode}. */
export class ArxivReviewError extends HarnessError {
  override readonly code: ArxivReviewErrorCode

  /**
   * @param message - names the failed operation and the safe next step.
   * @param code - failure class.
   * @param options - standard `cause` chaining.
   */
  constructor(message: string, code: ArxivReviewErrorCode, options?: ErrorOptions) {
    super(message, code, options)
    this.name = 'ArxivReviewError'
    this.code = code
  }
}
