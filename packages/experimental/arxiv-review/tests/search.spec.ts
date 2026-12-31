import { readFileSync } from 'node:fs'
import { XMLParser } from 'fast-xml-parser'
import { describe, expect, it, vi } from 'vitest'
import { ArxivReviewError } from '../src/error.ts'
import { buildArxivQueryUrl } from '../src/query.ts'
import { searchArxiv } from '../src/search.ts'
import type { ArxivQuery, FetchLike } from '../src/types.ts'

function fixture(name: string): string {
  return readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')
}

function respondWith(body: string, init?: ResponseInit): FetchLike {
  return async () => new Response(body, init)
}

async function captureFailure(promise: Promise<unknown>): Promise<ArxivReviewError> {
  const error = await promise.then(() => undefined, (reason: unknown) => reason)
  expect(error).toBeInstanceOf(ArxivReviewError)
  return error as ArxivReviewError
}

function atomEntry(
  overrides: Partial<Record<'id' | 'title' | 'summary' | 'author' | 'published' | 'category', string>> = {},
): string {
  const fields = {
    id: '<id>http://arxiv.org/abs/2401.12345v1</id>',
    title: '<title>Complete Paper</title>',
    summary: '<summary>Complete abstract.</summary>',
    author: '<author><name>Alice</name></author>',
    published: '<published>2024-01-22T17:53:59Z</published>',
    category: '<category term="cs.MA"/>',
    ...overrides,
  }
  return `<entry>${Object.values(fields).join('')}</entry>`
}

function feedWith(entryXml: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?><feed xmlns="http://www.w3.org/2005/Atom">${entryXml}</feed>`
}

describe('searchArxiv', () => {
  it('normal query: fetches the arXiv API and returns structured paper metadata', async () => {
    const requests: string[] = []
    const fetchMock: FetchLike = async (url) => {
      requests.push(url)
      return new Response(fixture('normal-query.xml'), { status: 200 })
    }

    const result = await searchArxiv(
      { terms: 'multi-agent orchestration', category: 'cs.MA', limit: 20 },
      { fetch: fetchMock },
    )

    expect(result.papers).toEqual([
      {
        arxivId: '2401.12345v2',
        title: 'Multi-Agent & Orchestration: A Survey',
        abstract: 'We study multi-agent orchestration across heterogeneous tools.',
        authors: ['Alice Zhang', 'Bob Li'],
        published: '2024-01-22T17:53:59Z',
        categories: ['cs.MA', 'cs.AI'],
        doi: '10.1234/example.1234',
      },
      {
        arxivId: '2401.67890v1',
        title: 'Tool Routing for Cooperative Agents',
        abstract: 'We present a routing policy for cooperative agents.',
        authors: ['Carol Wu'],
        published: '2024-01-24T09:30:00Z',
        categories: ['cs.MA'],
      },
    ])
    expect(result.message).toBeUndefined()
    expect(requests).toHaveLength(1)
    const request = new URL(requests[0] ?? '')
    expect(`${request.origin}${request.pathname}`).toBe('https://export.arxiv.org/api/query')
    expect(request.searchParams.get('search_query')).toBe('all:"multi-agent orchestration" AND cat:cs.MA')
    expect(request.searchParams.get('start')).toBe('0')
    expect(request.searchParams.get('max_results')).toBe('20')
  })

  it('version dedup: merges v1/v2 entries by base arXiv ID and keeps the newest metadata', async () => {
    const result = await searchArxiv(
      { terms: 'orchestration', limit: 10 },
      { fetch: respondWith(fixture('version-duplicates.xml')) },
    )

    expect(result.papers.map(paper => paper.arxivId)).toEqual([
      '2401.12345v2',
      '2401.99999v2',
      '2402.00001v1',
      '2402.00002',
    ])
    expect(result.papers[0]).toEqual({
      arxivId: '2401.12345v2',
      title: 'Orchestration v2',
      abstract: 'Version two abstract.',
      authors: ['New Author One', 'New Author Two'],
      published: '2024-01-10T00:00:00Z',
      categories: ['cs.MA', 'cs.AI'],
      doi: '10.5678/v2',
    })
    expect(result.papers[1]?.title).toBe('Second Paper v2')
    expect(result.papers[1]?.abstract).toBe('Second paper newest abstract.')
    expect(result.papers[3]?.title).toBe('Unversioned Paper')
  })

  it('zero matches: returns an empty list with an explicit zero-match statement instead of an error', async () => {
    const result = await searchArxiv(
      { terms: 'no such paper', limit: 5 },
      { fetch: respondWith(fixture('zero-matches.xml')) },
    )

    expect(result.papers).toEqual([])
    expect(result.message).toMatch(/no .*papers? matched/i)
  })

  it('over limit: truncates the complete result list to exactly the requested limit', async () => {
    const result = await searchArxiv(
      { terms: 'agents', limit: 5 },
      { fetch: respondWith(fixture('fifteen-results.xml')) },
    )

    expect(result.papers).toHaveLength(5)
    expect(result.papers.map(paper => paper.arxivId)).toEqual([
      '2401.00001v1',
      '2401.00002v1',
      '2401.00003v1',
      '2401.00004v1',
      '2401.00005v1',
    ])
  })

  it('malformed XML: fails with a parse error and produces no papers', async () => {
    const failure = await captureFailure(searchArxiv(
      { terms: 'agents', limit: 5 },
      { fetch: respondWith(fixture('malformed.xml')) },
    ))

    expect(failure.name).toBe('ArxivReviewError')
    expect(failure.code).toBe('ARXIV_REVIEW_PARSE_FAILED')
    expect(failure.message).toMatch(/parse|Atom|XML/i)
  })

  it('parse failure: rejects well-formed XML that is not an Atom feed', async () => {
    const failure = await captureFailure(searchArxiv(
      { terms: 'agents', limit: 5 },
      { fetch: respondWith('<?xml version="1.0"?><html><body>upstream error</body></html>') },
    ))

    expect(failure.code).toBe('ARXIV_REVIEW_PARSE_FAILED')
    expect(failure.message).toMatch(/Atom/i)
  })

  const invalidEntries: [string, string, RegExp][] = [
    ['a non-record entry', '<entry>just text</entry>', /not a record/],
    ['an invalid arXiv id URL', atomEntry({ id: '<id>http://example.com/abs/2401.12345v1</id>' }), /arXiv abstract URL/],
    ['a missing title', atomEntry({ title: '' }), /title is missing or empty/],
    ['a blank title', atomEntry({ title: '<title>   </title>' }), /title is missing or empty/],
    ['a missing summary', atomEntry({ summary: '' }), /summary is missing or empty/],
    ['a missing published date', atomEntry({ published: '' }), /published date is missing or empty/],
    ['missing authors', atomEntry({ author: '' }), /has no authors/],
    ['a non-record author', atomEntry({ author: '<author>Alice</author>' }), /author 1 is not a record/],
    [
      'an author without a name',
      atomEntry({ author: '<author><email>alice@example.com</email></author>' }),
      /author 1 name is missing or empty/,
    ],
    ['missing categories', atomEntry({ category: '' }), /has no categories/],
    ['a non-record category', atomEntry({ category: '<category>cs.MA</category>' }), /category 1 is not a record/],
    [
      'a category without a term',
      atomEntry({ category: '<category scheme="http://arxiv.org/schemas/atom"/>' }),
      /category 1 has no term/,
    ],
    ['a category with a blank term', atomEntry({ category: '<category term="  "/>' }), /category 1 has no term/],
  ]

  it.each(invalidEntries)('parse failure: rejects an Atom entry with %s', async (_label, entry, pattern) => {
    const failure = await captureFailure(searchArxiv(
      { terms: 'agents', limit: 5 },
      { fetch: respondWith(feedWith(entry)) },
    ))

    expect(failure.code).toBe('ARXIV_REVIEW_PARSE_FAILED')
    expect(failure.message).toMatch(pattern)
  })

  it('parse failure: converts an XML parser exception into a typed parse error', async () => {
    const spy = vi.spyOn(XMLParser.prototype, 'parse').mockImplementation(() => {
      throw new Error('parser exploded')
    })
    try {
      const failure = await captureFailure(searchArxiv(
        { terms: 'agents', limit: 5 },
        { fetch: respondWith(fixture('zero-matches.xml')) },
      ))
      expect(failure.code).toBe('ARXIV_REVIEW_PARSE_FAILED')
      expect(failure.message).toContain('parser exploded')
    } finally {
      spy.mockRestore()
    }
  })

  it('parse failure: rejects a parser result that is not an XML record', async () => {
    const spy = vi.spyOn(XMLParser.prototype, 'parse').mockReturnValueOnce(null)
    try {
      const failure = await captureFailure(searchArxiv(
        { terms: 'agents', limit: 5 },
        { fetch: respondWith(fixture('zero-matches.xml')) },
      ))
      expect(failure.code).toBe('ARXIV_REVIEW_PARSE_FAILED')
      expect(failure.message).toMatch(/not an Atom feed/)
    } finally {
      spy.mockRestore()
    }
  })

  it('network failure: fails with a typed network error preserving the cause', async () => {
    const cause = new TypeError('fetch failed')
    const fetchMock: FetchLike = async () => {
      throw cause
    }

    const failure = await captureFailure(searchArxiv({ terms: 'agents', limit: 5 }, { fetch: fetchMock }))

    expect(failure.name).toBe('ArxivReviewError')
    expect(failure.code).toBe('ARXIV_REVIEW_NETWORK_FAILED')
    expect(failure.cause).toBe(cause)
    expect(failure.message).toContain('arXiv')
    expect(failure.message).toMatch(/retry/i)
  })

  it('network failure: wraps a response stream failure as a network error', async () => {
    const cause = new TypeError('terminated')
    const response = new Response('')
    vi.spyOn(response, 'text').mockRejectedValue(cause)

    const failure = await captureFailure(searchArxiv({ terms: 'agents', limit: 5 }, { fetch: async () => response }))

    expect(failure.code).toBe('ARXIV_REVIEW_NETWORK_FAILED')
    expect(failure.cause).toBe(cause)
  })

  it('network failure: propagates caller cancellation instead of wrapping it', async () => {
    const abortError = Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' })
    const controller = new AbortController()
    controller.abort(abortError)
    const fetchMock: FetchLike = async () => {
      throw abortError
    }

    const error = await searchArxiv(
      { terms: 'agents', limit: 5 },
      { fetch: fetchMock, signal: controller.signal },
    ).then(() => undefined, (reason: unknown) => reason)

    expect(error).toBe(abortError)
  })

  const httpCases: [string, ResponseInit, RegExp][] = [
    ['with status text', { status: 502, statusText: 'Bad Gateway' }, /HTTP 502 Bad Gateway/],
    ['without status text', { status: 500 }, /HTTP 500/],
    ['rate limited', { status: 429, statusText: 'Too Many Requests' }, /HTTP 429 Too Many Requests; the service is rate limited or temporarily unavailable; wait and retry later/],
    ['temporarily unavailable', { status: 503 }, /HTTP 503; the service is rate limited or temporarily unavailable; wait and retry later/],
  ]

  it.each(httpCases)('HTTP failure %s: fails with a typed HTTP error naming the status', async (_label, init, pattern) => {
    const failure = await captureFailure(searchArxiv(
      { terms: 'agents', limit: 5 },
      { fetch: respondWith('Bad Gateway', init) },
    ))

    expect(failure.code).toBe('ARXIV_REVIEW_HTTP_ERROR')
    expect(failure.message).toMatch(pattern)
    expect(failure.message).toMatch(/retry/i)
  })

  it('uses the global fetch by default when no fetch implementation is provided', async () => {
    vi.stubGlobal('fetch', async () => new Response(fixture('zero-matches.xml'), { status: 200 }))
    try {
      const result = await searchArxiv({ terms: 'agents', limit: 1 })
      expect(result.papers).toEqual([])
      expect(result.message).toMatch(/no .*matched/i)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('passes the caller cancellation signal to fetch', async () => {
    const controller = new AbortController()
    let receivedSignal: AbortSignal | null | undefined
    const fetchMock: FetchLike = async (_url, init) => {
      receivedSignal = init?.signal
      return new Response(fixture('zero-matches.xml'), { status: 200 })
    }

    await searchArxiv({ terms: 'agents', limit: 1 }, { fetch: fetchMock, signal: controller.signal })

    expect(receivedSignal).toBe(controller.signal)
  })

  it('sends a descriptive product User-Agent header', async () => {
    let receivedHeaders: HeadersInit | undefined
    const fetchMock: FetchLike = async (_url, init) => {
      receivedHeaders = init?.headers
      return new Response(fixture('zero-matches.xml'), { status: 200 })
    }

    await searchArxiv({ terms: 'agents', limit: 1 }, { fetch: fetchMock })

    expect(receivedHeaders).toMatchObject({ 'user-agent': 'deepseek-harness/0.0.1 (+https://github.com/deepseek-ai)' })
  })

  it('rejects a limit above the configured maximum before any request', async () => {
    const fetchMock = vi.fn<FetchLike>()
    const failure = await captureFailure(searchArxiv(
      { terms: 'agents', limit: 51 },
      { fetch: fetchMock, maxLimit: 50 },
    ))

    expect(failure.code).toBe('ARXIV_REVIEW_INVALID_ARGUMENT')
    expect(failure.message).toContain('limit must be at most 50')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('maps a request timeout to a retryable network failure', async () => {
    vi.useFakeTimers()
    try {
      const fetchMock: FetchLike = async (_url, init) => new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const reason: unknown = init.signal?.reason
          reject(reason instanceof Error ? reason : new Error('aborted'))
        })
      })
      const pending = searchArxiv(
        { terms: 'agents', limit: 1 },
        { fetch: fetchMock, timeoutMs: 5000 },
      ).then(() => undefined, (reason: unknown) => reason)

      await vi.advanceTimersByTimeAsync(5000)
      const error = await pending

      expect(error).toBeInstanceOf(ArxivReviewError)
      expect((error as ArxivReviewError).code).toBe('ARXIV_REVIEW_NETWORK_FAILED')
      expect((error as Error).message).toContain('timed out after 5 seconds')
      expect((error as Error).message).toMatch(/retry/i)
    } finally {
      vi.useRealTimers()
    }
  })

  it('propagates caller cancellation even when a timeout is configured', async () => {
    const abortError = Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' })
    const controller = new AbortController()
    const fetchMock: FetchLike = async () => {
      controller.abort(abortError)
      throw abortError
    }

    const error = await searchArxiv(
      { terms: 'agents', limit: 1 },
      { fetch: fetchMock, signal: controller.signal, timeoutMs: 5000 },
    ).then(() => undefined, (reason: unknown) => reason)

    expect(error).toBe(abortError)
  })
})

describe('buildArxivQueryUrl', () => {
  it('encodes terms, category, date range, and result limit', () => {
    const url = buildArxivQueryUrl({
      terms: '  multi-agent   orchestration ',
      category: 'cs.MA',
      dateRange: { from: '2024-01-01', to: '2024-12-31' },
      limit: 7,
    })

    expect(url.searchParams.get('search_query')).toBe(
      'all:"multi-agent orchestration" AND cat:cs.MA AND submittedDate:[202401010000 TO 202412312359]',
    )
    expect(url.searchParams.get('start')).toBe('0')
    expect(url.searchParams.get('max_results')).toBe('7')
  })

  it('uses open bounds for a partial date range', () => {
    const fromOnly = buildArxivQueryUrl({ terms: 'agents', dateRange: { from: '2024-06-01' }, limit: 1 })
    expect(fromOnly.searchParams.get('search_query')).toBe(
      'all:"agents" AND submittedDate:[202406010000 TO 999912312359]',
    )
    const toOnly = buildArxivQueryUrl({ terms: 'agents', dateRange: { to: '2024-12-31' }, limit: 2 })
    expect(toOnly.searchParams.get('search_query')).toBe(
      'all:"agents" AND submittedDate:[199101010000 TO 202412312359]',
    )
  })

  it('uses the 1991 archive start for a to-only date range', () => {
    const url = buildArxivQueryUrl({ terms: 'agents', dateRange: { to: '2024-12-31' }, limit: 2 })
    expect(url.searchParams.get('search_query')).toBe(
      'all:"agents" AND submittedDate:[199101010000 TO 202412312359]',
    )
  })

  const invalidQueries: [string, ArxivQuery][] = [
    ['zero limit', { terms: 'agents', limit: 0 }],
    ['fractional limit', { terms: 'agents', limit: 1.5 }],
    ['blank terms', { terms: '   ', limit: 5 }],
    ['blank category', { terms: 'agents', category: '   ', limit: 5 }],
    ['category with whitespace', { terms: 'agents', category: 'cs MA', limit: 5 }],
    ['malformed date', { terms: 'agents', dateRange: { from: '2024/01/01' }, limit: 5 }],
    ['invalid calendar date', { terms: 'agents', dateRange: { from: '2024-13-01' }, limit: 5 }],
    ['empty date range', { terms: 'agents', dateRange: {}, limit: 5 }],
    ['reversed date range', { terms: 'agents', dateRange: { from: '2024-02-01', to: '2024-01-01' }, limit: 5 }],
  ]

  it.each(invalidQueries)('rejects %s before any request', (_label, invalidQuery) => {
    let error: unknown
    try {
      buildArxivQueryUrl(invalidQuery)
    } catch (caught) {
      error = caught
    }
    expect(error).toBeInstanceOf(ArxivReviewError)
    expect((error as ArxivReviewError).code).toBe('ARXIV_REVIEW_INVALID_ARGUMENT')
  })
})
