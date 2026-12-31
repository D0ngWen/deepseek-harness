/** Structured-output JSON Schemas for paper cards and review issue lists. @module */

import type { JsonSchemaNode, ObjectJsonSchema } from '@deepseek-ai/dsh-tools'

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
      enum: ['abstract', 'fulltext'],
      description: 'Source of the evidence. Use "abstract" for evidence from the paper abstract; "fulltext" is for full-text evidence.',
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
