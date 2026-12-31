/** Atom XML parsing and arXiv metadata extraction. @module */

import { errorMessage } from '@deepseek-ai/dsh-error'
import { XMLParser, XMLValidator } from 'fast-xml-parser'
import { ArxivReviewError } from './error.ts'
import type { ArxivPaper } from './types.ts'

/**
 * Parse an arXiv API Atom XML response into paper metadata.
 * @param xml - raw Atom XML response text.
 * @returns paper metadata in feed order; an Atom feed without entries yields an empty list.
 * @throws {ArxivReviewError} `ARXIV_REVIEW_PARSE_FAILED` when the XML is malformed, is not an Atom feed, or an entry
 * lacks required metadata.
 */
export function parseAtomFeed(xml: string): ArxivPaper[] {
  // oxlint-disable-next-line typescript/no-deprecated -- fast-xml-parser ships XMLValidator; avoid duplicating the parser dependency.
  const validation = XMLValidator.validate(xml)
  if (validation !== true) {
    throw parseFailure(
      `malformed XML at line ${validation.err.line}, column ${validation.err.col}: ${validation.err.msg}`,
      validation.err,
    )
  }
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    parseTagValue: false,
    parseAttributeValue: false,
  })
  let document: unknown
  try {
    document = parser.parse(xml)
  } catch (error) {
    throw parseFailure(`XML parser rejected the response: ${errorMessage(error)}`, error)
  }
  const feed = isRecord(document) ? document.feed : undefined
  if (!isRecord(feed)) {
    throw parseFailure('response is not an Atom feed')
  }
  return toArray(feed.entry).map((entry, index) => parseEntry(entry, index + 1))
}

function parseEntry(entry: unknown, position: number): ArxivPaper {
  if (!isRecord(entry)) {
    throw parseFailure(`Atom entry ${position} is not a record`)
  }
  const idUrl = requireText(entry.id, `entry ${position} id`)
  const arxivId = extractArxivId(idUrl, position)
  const title = normalizeWhitespace(requireText(entry.title, `entry ${position} title`))
  const abstract = normalizeWhitespace(requireText(entry.summary, `entry ${position} summary`))
  const authors = parseAuthors(entry.author, position)
  const published = requireText(entry.published, `entry ${position} published date`)
  const categories = parseCategories(entry.category, position)
  const paper: ArxivPaper = { arxivId, title, abstract, authors, published, categories }
  const doi = optionalText(entry['arxiv:doi'])
  if (doi !== undefined && doi.length > 0) paper.doi = doi
  return paper
}

function extractArxivId(idUrl: string, position: number): string {
  const match = /^https?:\/\/arxiv\.org\/abs\/(\S+)$/.exec(idUrl)
  const arxivId = match?.[1]
  if (arxivId === undefined) {
    throw parseFailure(`Atom entry ${position} id "${idUrl}" is not an arXiv abstract URL`)
  }
  return arxivId
}

function parseAuthors(value: unknown, position: number): string[] {
  const authors = toArray(value)
  if (authors.length === 0) {
    throw parseFailure(`Atom entry ${position} has no authors`)
  }
  return authors.map((author, authorIndex) => {
    if (!isRecord(author)) {
      throw parseFailure(`Atom entry ${position} author ${authorIndex + 1} is not a record`)
    }
    return normalizeWhitespace(requireText(author.name, `entry ${position} author ${authorIndex + 1} name`))
  })
}

function parseCategories(value: unknown, position: number): string[] {
  const categories = toArray(value)
  if (categories.length === 0) {
    throw parseFailure(`Atom entry ${position} has no categories`)
  }
  return categories.map((category, categoryIndex) => {
    if (!isRecord(category)) {
      throw parseFailure(`Atom entry ${position} category ${categoryIndex + 1} is not a record`)
    }
    const term = category['@_term']
    if (typeof term !== 'string' || term.trim().length === 0) {
      throw parseFailure(`Atom entry ${position} category ${categoryIndex + 1} has no term`)
    }
    return term.trim()
  })
}

function requireText(value: unknown, label: string): string {
  const text = textOf(value)
  if (text === undefined || text.trim().length === 0) {
    throw parseFailure(`Atom ${label} is missing or empty`)
  }
  return text.trim()
}

function optionalText(value: unknown): string | undefined {
  const text = textOf(value)
  return text?.trim()
}

function textOf(value: unknown): string | undefined {
  if (typeof value === 'string') return value
  if (isRecord(value) && typeof value['#text'] === 'string') return value['#text']
  return undefined
}

function toArray(value: unknown): unknown[] {
  if (value === undefined) return []
  return Array.isArray(value) ? value : [value]
}

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseFailure(message: string, cause?: unknown): ArxivReviewError {
  return new ArxivReviewError(
    `Failed to parse the arXiv API response: ${message}. No papers were returned.`,
    'ARXIV_REVIEW_PARSE_FAILED',
    cause === undefined ? undefined : { cause },
  )
}
