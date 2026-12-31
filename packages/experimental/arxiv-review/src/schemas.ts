/** Structured-output JSON Schemas for the four literature-review roles. @module */

import type { JsonSchemaNode, ObjectJsonSchema } from '@deepseek-ai/dsh-tools'

const PAPER_METADATA_SCHEMA: JsonSchemaNode = {
  type: 'object',
  additionalProperties: false,
  properties: {
    arxivId: { type: 'string', description: 'Versioned arXiv identifier, such as 2401.12345v2.' },
    title: { type: 'string', description: 'Paper title.' },
    abstract: { type: 'string', description: 'Paper abstract.' },
    authors: { type: 'array', items: { type: 'string' }, description: 'Author names in feed order.' },
    published: { type: 'string', description: 'Submission timestamp as returned by arXiv.' },
    categories: { type: 'array', items: { type: 'string' }, description: 'arXiv category terms.' },
    doi: { type: 'string', description: 'DOI when the paper declares one.' },
  },
  required: ['arxivId', 'title', 'abstract', 'authors', 'published', 'categories'],
}

/** Schema for the candidate paper list returned by the retriever role. */
export const PAPER_LIST_SCHEMA: ObjectJsonSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    papers: {
      type: 'array',
      items: PAPER_METADATA_SCHEMA,
      description: 'Candidate papers that match the requested topic.',
    },
    message: {
      type: 'string',
      description: 'Optional note explaining why the list is empty.',
    },
  },
  required: ['papers'],
}

const EVIDENCE_SCHEMA: JsonSchemaNode = {
  type: 'object',
  additionalProperties: false,
  properties: {
    location: {
      type: 'string',
      description: 'Where the evidence appears, such as "abstract" or "abstract:sentence 2".',
    },
    quote: {
      type: 'string',
      description: 'Verbatim excerpt from the paper that supports the claim.',
    },
    extractionType: {
      type: 'string',
      enum: ['direct_quote', 'inference'],
      description: 'Whether the quote states the claim directly or supports an inference.',
    },
    confidence: {
      type: 'number',
      description: 'Confidence that the evidence supports the claim, from 0 to 1.',
    },
    source: {
      type: 'string',
      enum: ['abstract'],
      // v1 extracts evidence from abstracts only; v2 adds full-text sources.
      description: 'Source of the evidence. v1 accepts only "abstract".',
    },
  },
  required: ['location', 'quote', 'extractionType', 'confidence', 'source'],
}

/** Schema for one paper card produced by the analyst role and persisted under `papers/<arXiv ID>.json`. */
export const PAPER_CARD_SCHEMA: ObjectJsonSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    arxivId: {
      type: 'string',
      description: 'Versioned arXiv identifier of the paper, such as 2401.12345v2.',
    },
    title: {
      type: 'string',
      description: 'Paper title.',
    },
    researchQuestion: {
      type: 'string',
      description: 'Research question the paper addresses.',
    },
    method: {
      type: 'string',
      description: 'Methods the paper uses.',
    },
    data: {
      type: 'string',
      description: 'Data the paper uses or produces.',
    },
    results: {
      type: 'string',
      description: 'Main results the paper reports.',
    },
    limitations: {
      type: 'string',
      description: 'Limitations the paper states or the analysis identifies.',
    },
    evidence: {
      type: 'array',
      items: EVIDENCE_SCHEMA,
      description: 'Evidence entries supporting the card, each traceable to the paper.',
    },
    qualityScore: {
      type: 'number',
      description: 'Overall quality score from 0 (lowest) to 10 (highest).',
    },
    researchGaps: {
      type: 'array',
      items: { type: 'string' },
      description: 'Open research gaps and future directions the paper marks.',
    },
  },
  required: [
    'arxivId',
    'title',
    'researchQuestion',
    'method',
    'data',
    'results',
    'limitations',
    'evidence',
    'qualityScore',
    'researchGaps',
  ],
}

const REVIEW_ISSUE_TARGET_SCHEMA: JsonSchemaNode = {
  description: 'Stage that must address the issue; analysis issues name the affected paper.',
  oneOf: [
    {
      type: 'object',
      additionalProperties: false,
      properties: {
        stage: { type: 'string', const: 'analysis', description: 'Issue belongs to one paper card.' },
        arxivId: { type: 'string', description: 'Versioned arXiv identifier of the paper whose card needs rework.' },
      },
      required: ['stage', 'arxivId'],
    },
    {
      type: 'object',
      additionalProperties: false,
      properties: {
        stage: { type: 'string', const: 'synthesis', description: 'Issue belongs to the review draft or matrix.' },
      },
      required: ['stage'],
    },
  ],
}

const MATRIX_ROW_SCHEMA: JsonSchemaNode = {
  type: 'object',
  additionalProperties: false,
  properties: {
    theme: { type: 'string', description: 'Theme grouping related papers.' },
    method: { type: 'string', description: 'Method or approach shared by the papers.' },
    time: { type: 'string', description: 'Publication period or year for the row.' },
    arxivIds: {
      type: 'array',
      items: { type: 'string' },
      description: 'Versioned arXiv identifiers of papers in this theme-method-time cell.',
    },
  },
  required: ['theme', 'method', 'time', 'arxivIds'],
}

/** Schema for the review draft and theme-method-time matrix returned by the synthesizer role. */
export const REVIEW_DRAFT_SCHEMA: ObjectJsonSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    review: {
      type: 'string',
      description: 'Review draft in Markdown; every argument binds arXiv IDs, evidence locations, quotes, extraction types, and confidence.',
    },
    matrix: {
      type: 'array',
      items: MATRIX_ROW_SCHEMA,
      description: 'Theme-method-time matrix rows.',
    },
    unsupportedClaims: {
      type: 'array',
      items: { type: 'string' },
      description: 'Claims the paper cards do not support; empty when every claim is supported.',
    },
  },
  required: ['review', 'matrix', 'unsupportedClaims'],
}

/** Schema for the reviewer issue list persisted as `review-issues.json`. */
export const REVIEW_ISSUES_SCHEMA: ObjectJsonSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    issues: {
      type: 'array',
      description: 'All issues found in one review pass, blocking and non-blocking.',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          severity: {
            type: 'string',
            enum: ['blocking', 'non_blocking'],
            description: 'Whether the issue blocks acceptance or is recorded as a non-blocking suggestion.',
          },
          target: REVIEW_ISSUE_TARGET_SCHEMA,
          description: {
            type: 'string',
            description: 'Problem found and the correction the rework must make.',
          },
        },
        required: ['severity', 'target', 'description'],
      },
    },
  },
  required: ['issues'],
}
