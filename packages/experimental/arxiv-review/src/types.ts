/** Shared types for deterministic arXiv retrieval. @module */

/** Inclusive submission-date bounds in `YYYY-MM-DD` format. */
export interface ArxivDateRange {
  /** Earliest submission date to include. */
  from?: string
  /** Latest submission date to include. */
  to?: string
}

/** Parameters for one arXiv API search. */
export interface ArxivQuery {
  /** Free-text search terms matched against arXiv metadata. */
  terms: string
  /** Optional arXiv category filter such as `cs.MA`. */
  category?: string
  /** Optional submission-date range filter. */
  dateRange?: ArxivDateRange
  /** Maximum number of unique papers to return (positive integer). */
  limit: number
}

/** Metadata extracted from one arXiv Atom entry. */
export interface ArxivPaper {
  /** Versioned arXiv identifier from the entry's `<id>` URL, such as `2401.12345v2`. */
  arxivId: string
  /** Whitespace-normalized paper title. */
  title: string
  /** Whitespace-normalized abstract. */
  abstract: string
  /** Author names in feed order. */
  authors: string[]
  /** Submission timestamp (`<published>`) as returned by the arXiv API. */
  published: string
  /** arXiv category terms in feed order. */
  categories: string[]
  /** DOI when the entry declares one. */
  doi?: string
}

/** Outcome of a successful arXiv search. */
export interface ArxivSearchResult {
  /** Unique papers in API order, truncated to the query limit. */
  papers: ArxivPaper[]
  /** Explicit zero-match statement; present only when `papers` is empty. */
  message?: string
}

/** Fetch-compatible function used to request the arXiv API. */
export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>

/** Dependencies and cancellation controls for one search. */
export interface SearchArxivOptions {
  /** Fetch implementation; defaults to the runtime's global `fetch`. */
  fetch?: FetchLike
  /** Cancels the in-flight request; abort failures propagate unchanged. */
  signal?: AbortSignal
}
