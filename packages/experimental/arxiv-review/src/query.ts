/** arXiv API request URL construction and query validation. @module */

import { ArxivReviewError } from './error.ts'
import type { ArxivDateRange, ArxivQuery } from './types.ts'

/** arXiv Atom API endpoint for search queries. */
const ARXIV_API_URL = 'https://export.arxiv.org/api/query'

/**
 * Build the arXiv API request URL for one search query.
 * @param query - search terms, optional filters, and result limit.
 * @returns the request URL with `search_query`, `start`, and `max_results` parameters.
 * @throws {ArxivReviewError} `ARXIV_REVIEW_INVALID_ARGUMENT` when a query field violates its constraint.
 */
export function buildArxivQueryUrl(query: ArxivQuery): URL {
  const terms = query.terms.replace(/"/g, ' ').replace(/\s+/g, ' ').trim()
  if (terms.length === 0) {
    throw invalidArgument('search terms must contain at least one non-whitespace character')
  }
  if (!Number.isInteger(query.limit) || query.limit < 1) {
    throw invalidArgument(`limit must be a positive integer, received ${String(query.limit)}`)
  }

  const clauses = [`all:"${terms}"`]
  if (query.category !== undefined) {
    const category = query.category.trim()
    if (category.length === 0 || /\s/.test(category)) {
      throw invalidArgument('category must be a non-empty arXiv category without whitespace, such as cs.MA')
    }
    clauses.push(`cat:${category}`)
  }
  if (query.dateRange !== undefined) {
    clauses.push(buildDateClause(query.dateRange))
  }

  const url = new URL(ARXIV_API_URL)
  url.searchParams.set('search_query', clauses.join(' AND '))
  url.searchParams.set('start', '0')
  url.searchParams.set('max_results', String(query.limit))
  return url
}

function buildDateClause(dateRange: ArxivDateRange): string {
  const { from, to } = dateRange
  if (from === undefined && to === undefined) {
    throw invalidArgument('dateRange must set from, to, or both')
  }
  // arXiv launched in 1991; an open lower bound starts at the archive's earliest year.
  const start = from === undefined ? '199101010000' : `${toArxivDateBound(from, 'from')}0000`
  const end = to === undefined ? '999912312359' : `${toArxivDateBound(to, 'to')}2359`
  if (start > end) {
    throw invalidArgument(`dateRange from ${String(from)} must not be after to ${String(to)}`)
  }
  return `submittedDate:[${start} TO ${end}]`
}

function toArxivDateBound(value: string, field: string): string {
  const trimmed = value.trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    throw invalidArgument(`dateRange.${field} must use YYYY-MM-DD, received "${value}"`)
  }
  const year = Number(trimmed.slice(0, 4))
  const month = Number(trimmed.slice(5, 7))
  const day = Number(trimmed.slice(8, 10))
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw invalidArgument(`dateRange.${field} is not a valid calendar date: "${value}"`)
  }
  return `${trimmed.slice(0, 4)}${trimmed.slice(5, 7)}${trimmed.slice(8, 10)}`
}

function invalidArgument(detail: string): ArxivReviewError {
  return new ArxivReviewError(`Invalid arXiv query: ${detail}.`, 'ARXIV_REVIEW_INVALID_ARGUMENT')
}
