/** Model-facing `arxiv_search` tool: schema, execution, rendering, and presentation. @module */

import { defineTool, type GenericCallView, type GenericResultView, type InferArgs, type ToolResult } from '@deepseek-ai/dsh-tools'
import { searchArxiv } from './search.ts'

const ARXIV_SEARCH_DESCRIPTION =
  'Search arXiv and return paper metadata: arXiv ID, title, abstract, authors, submission date, categories, and DOI '
  + 'when available. Duplicate versions of a paper are merged into its newest version, and at most limit papers are '
  + 'returned. A query with no matches returns an empty list with a message.'

const PARAMETERS = {
  terms: {
    type: 'string',
    required: true,
    description: 'Free-text search terms matched against arXiv metadata, such as multi-agent orchestration.',
  },
  category: {
    type: 'string',
    description: 'Optional arXiv category filter such as cs.MA or cs.AI. Omit to search all categories.',
  },
  dateRange: {
    type: 'object',
    additionalProperties: false,
    description: 'Optional inclusive submission-date range in YYYY-MM-DD format. Omit to search all dates.',
    properties: {
      from: { type: 'string', description: 'Earliest submission date to include (YYYY-MM-DD).' },
      to: { type: 'string', description: 'Latest submission date to include (YYYY-MM-DD).' },
    },
  },
  limit: {
    type: 'integer',
    required: true,
    description: 'Positive maximum number of unique papers to return.',
  },
} as const

const PAPER_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    arxivId: { type: 'string', required: true },
    title: { type: 'string', required: true },
    abstract: { type: 'string', required: true },
    authors: { type: 'array', required: true, items: { type: 'string' } },
    published: { type: 'string', required: true },
    categories: { type: 'array', required: true, items: { type: 'string' } },
    doi: { type: 'string' },
  },
} as const

const OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    papers: { type: 'array', required: true, items: PAPER_SCHEMA },
    message: { type: 'string' },
  },
} as const

type ArxivSearchArgs = InferArgs<typeof PARAMETERS>

function presentCall(args: ArxivSearchArgs): GenericCallView {
  return { card: 'generic', title: `Search arXiv: ${args.terms}`, kind: 'search', rawInput: args }
}

function presentResult(args: ArxivSearchArgs, result: ToolResult): GenericResultView | undefined {
  return result.isError ? undefined : { card: 'generic', title: `Search arXiv: ${args.terms}` }
}

/**
 * Build the model-facing `arxiv_search` tool definition.
 * @returns a registry-ready tool that searches arXiv and returns deduplicated paper metadata.
 */
export function createArxivSearchTool() {
  return defineTool({
    name: 'arxiv_search',
    host: 'independent',
    description: ARXIV_SEARCH_DESCRIPTION,
    parameters: PARAMETERS,
    output: {
      schema: OUTPUT_SCHEMA,
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      return searchArxiv(
        {
          terms: args.terms,
          limit: args.limit,
          ...args.category === undefined ? {} : { category: args.category },
          ...args.dateRange === undefined ? {} : { dateRange: args.dateRange },
        },
        { signal: exec.signal },
      )
    },
    presentCall,
    presentResult,
  })
}
