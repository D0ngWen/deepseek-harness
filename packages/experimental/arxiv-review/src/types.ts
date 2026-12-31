/** Shared types for arXiv retrieval, paper cards, and review issues. @module */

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

/** Dependencies, limits, and cancellation controls for one search. */
export interface SearchArxivOptions {
  /** Fetch implementation; defaults to the runtime's global `fetch`. */
  fetch?: FetchLike
  /** Cancels the in-flight request; caller abort failures propagate unchanged. */
  signal?: AbortSignal
  /** Deadline for the API request in milliseconds; omitted means no deadline. */
  timeoutMs?: number
  /** Largest accepted `limit`; omitted leaves only the positive-integer constraint. */
  maxLimit?: number
}

/** Source depth of one piece of paper evidence; v1 accepts only `abstract` and v2 extends it with full text. */
export type EvidenceSource = 'abstract'

/** How an evidence quote relates to the claim it supports. */
export type EvidenceExtractionType = 'direct_quote' | 'inference'

/** One traceable evidence entry in a paper card. */
export interface PaperEvidence {
  /** Where the evidence appears, such as `abstract` or `abstract:sentence 2`. */
  location: string
  /** Verbatim excerpt from the paper that supports the claim. */
  quote: string
  /** Whether the quote states the claim directly or supports an inference. */
  extractionType: EvidenceExtractionType
  /** Confidence that the evidence supports the claim, from 0 to 1. */
  confidence: number
  /** Source depth the evidence came from; v1 analysis uses `abstract`. */
  source: EvidenceSource
}

/** Structured analysis result for one paper, persisted as `papers/<arXiv ID>.json`. */
export interface PaperCard {
  /** Versioned arXiv identifier of the analyzed paper. */
  arxivId: string
  /** Paper title. */
  title: string
  /** Research question the paper addresses. */
  researchQuestion: string
  /** Methods the paper uses. */
  method: string
  /** Data the paper uses or produces. */
  data: string
  /** Main results the paper reports. */
  results: string
  /** Limitations the paper states or the analysis identifies. */
  limitations: string
  /** Evidence entries supporting the card, each traceable to the paper. */
  evidence: PaperEvidence[]
  /** Overall quality score from 0 (lowest) to 10 (highest). */
  qualityScore: number
  /** Open research gaps and future directions the paper marks. */
  researchGaps: string[]
}

/** One row of the theme-method-time matrix. */
export interface ReviewMatrixRow {
  /** Theme grouping related papers. */
  theme: string
  /** Method or approach shared by the papers. */
  method: string
  /** Publication period or year for the row. */
  time: string
  /** Versioned arXiv identifiers of papers in this theme-method-time cell. */
  arxivIds: string[]
}

/** Review draft and theme-method-time matrix returned by the synthesizer role. */
export interface ReviewDraft {
  /** Review draft in Markdown with every argument bound to evidence. */
  review: string
  /** Theme-method-time matrix rows. */
  matrix: ReviewMatrixRow[]
  /** Claims the paper cards do not support. */
  unsupportedClaims: string[]
}

/** Whether a review issue blocks acceptance or is recorded as a suggestion. */
export type ReviewIssueSeverity = 'blocking' | 'non_blocking'

/** Pipeline stage that must address one review issue. */
export type ReviewIssueTarget =
  | { stage: 'analysis'; arxivId: string }
  | { stage: 'synthesis' }

/** One finding from the reviewer. */
export interface ReviewIssue {
  /** Whether the issue blocks acceptance or is recorded as a suggestion. */
  severity: ReviewIssueSeverity
  /** Stage that must address the issue; analysis issues name the affected paper. */
  target: ReviewIssueTarget
  /** Problem found and the correction the rework must make. */
  description: string
}

/** Reviewer output persisted as `review-issues.json`. */
export interface ReviewIssues {
  /** All issues found in one review pass, blocking and non-blocking. */
  issues: ReviewIssue[]
}
