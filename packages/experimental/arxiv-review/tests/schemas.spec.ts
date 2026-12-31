import { assertObjectJsonSchema, validateJsonSchemaValue, type ObjectJsonSchema } from '@deepseek-ai/dsh-tools'
import { describe, expect, it } from 'vitest'
import { PAPER_CARD_SCHEMA, PAPER_LIST_SCHEMA, REVIEW_DRAFT_SCHEMA, REVIEW_ISSUES_SCHEMA } from '../src/schemas.ts'
import type { PaperCard, PaperEvidence, ReviewDraft, ReviewIssue, ReviewIssues } from '../src/types.ts'

const validEvidence: PaperEvidence = {
  location: 'abstract:sentence 2',
  quote: 'We study multi-agent orchestration across heterogeneous tools.',
  extractionType: 'direct_quote',
  confidence: 0.9,
  source: 'abstract',
}

const validPaperCard: PaperCard = {
  arxivId: '2401.12345v2',
  title: 'Multi-Agent Orchestration: A Survey',
  researchQuestion: 'How do multi-agent systems coordinate heterogeneous tools?',
  method: 'We survey orchestration architectures and compare coordination protocols.',
  data: '42 papers published between 2020 and 2024.',
  results: 'Centralized schedulers dominate; decentralized protocols remain rare.',
  limitations: 'The survey covers only English-language arXiv preprints.',
  evidence: [validEvidence],
  qualityScore: 7.5,
  researchGaps: ['Evaluate decentralized coordination under tool failures.'],
}

const validBlockingIssue: ReviewIssue = {
  severity: 'blocking',
  target: { stage: 'analysis', arxivId: '2401.12345v2' },
  description: 'The claimed speedup is not supported by any quoted result.',
}

const validNonBlockingIssue: ReviewIssue = {
  severity: 'non_blocking',
  target: { stage: 'synthesis' },
  description: 'Consider grouping the 2021 papers under one theme.',
}

const validReviewIssues: ReviewIssues = {
  issues: [validBlockingIssue, validNonBlockingIssue],
}

function violationsOf(schema: ObjectJsonSchema, value: unknown): string[] {
  return validateJsonSchemaValue(schema, value)
}

const validPaperList = {
  papers: [{
    arxivId: '2401.12345v2',
    title: 'Multi-Agent Orchestration: A Survey',
    abstract: 'We study multi-agent orchestration across heterogeneous tools.',
    authors: ['Alice Zhang', 'Bob Li'],
    published: '2024-01-22T17:53:59Z',
    categories: ['cs.MA', 'cs.AI'],
    doi: '10.1234/example.1234',
  }],
}

const validReviewDraft: ReviewDraft = {
  review: '# Review\n\nCentralized schedulers dominate (2401.12345v2, abstract:sentence 2).',
  matrix: [{
    theme: 'Orchestration architectures',
    method: 'Survey and protocol comparison',
    time: '2024',
    arxivIds: ['2401.12345v2'],
  }],
  unsupportedClaims: [],
}

describe('paper list schema', () => {
  it('is an object-rooted schema in the enforced subagent output subset', () => {
    expect(() => { assertObjectJsonSchema(PAPER_LIST_SCHEMA) }).not.toThrow()
  })

  it('accepts a valid paper list and rejects a paper missing its abstract', () => {
    expect(violationsOf(PAPER_LIST_SCHEMA, validPaperList)).toEqual([])
    const { abstract: _abstract, ...withoutAbstract } = validPaperList.papers[0]!
    expect(violationsOf(PAPER_LIST_SCHEMA, { papers: [withoutAbstract] })).toEqual([
      'missing required property "value.papers[0].abstract"',
    ])
  })
})

describe('review draft schema', () => {
  it('is an object-rooted schema in the enforced subagent output subset', () => {
    expect(() => { assertObjectJsonSchema(REVIEW_DRAFT_SCHEMA) }).not.toThrow()
  })

  it('accepts a valid review draft and rejects a matrix row without arXiv IDs', () => {
    expect(violationsOf(REVIEW_DRAFT_SCHEMA, validReviewDraft)).toEqual([])
    const { arxivIds: _arxivIds, ...withoutArxivIds } = validReviewDraft.matrix[0]!
    expect(violationsOf(REVIEW_DRAFT_SCHEMA, { ...validReviewDraft, matrix: [withoutArxivIds] })).toEqual([
      'missing required property "value.matrix[0].arxivIds"',
    ])
  })
})

describe('paper card schema', () => {
  it('is an object-rooted schema in the enforced subagent output subset', () => {
    expect(() => { assertObjectJsonSchema(PAPER_CARD_SCHEMA) }).not.toThrow()
  })

  it('accepts a valid paper card', () => {
    expect(violationsOf(PAPER_CARD_SCHEMA, validPaperCard)).toEqual([])
  })

  it('rejects a paper card whose evidence entry lacks source', () => {
    const evidenceWithoutSource = {
      location: validEvidence.location,
      quote: validEvidence.quote,
      extractionType: validEvidence.extractionType,
      confidence: validEvidence.confidence,
    }
    const card = { ...validPaperCard, evidence: [evidenceWithoutSource] }
    expect(violationsOf(PAPER_CARD_SCHEMA, card)).toEqual(['missing required property "value.evidence[0].source"'])
  })

  it('accepts only abstract evidence in v1', () => {
    const pdf = { ...validPaperCard, evidence: [{ ...validEvidence, source: 'pdf' }] }
    expect(violationsOf(PAPER_CARD_SCHEMA, pdf)).toEqual([
      '"value.evidence[0].source" must be one of ["abstract"]',
    ])
    const fulltext = { ...validPaperCard, evidence: [{ ...validEvidence, source: 'fulltext' }] }
    expect(violationsOf(PAPER_CARD_SCHEMA, fulltext)).toEqual([
      '"value.evidence[0].source" must be one of ["abstract"]',
    ])
  })
})

describe('review issues schema', () => {
  it('is an object-rooted schema in the enforced subagent output subset', () => {
    expect(() => { assertObjectJsonSchema(REVIEW_ISSUES_SCHEMA) }).not.toThrow()
  })

  it('accepts blocking and non-blocking issues', () => {
    expect(violationsOf(REVIEW_ISSUES_SCHEMA, validReviewIssues)).toEqual([])
  })

  it('rejects an issue without a blocking or non-blocking severity', () => {
    const issues = { issues: [{ ...validBlockingIssue, severity: 'minor' }] }
    expect(violationsOf(REVIEW_ISSUES_SCHEMA, issues)).toEqual([
      '"value.issues[0].severity" must be one of ["blocking","non_blocking"]',
    ])
  })

  it('requires an arXiv ID for an analysis target', () => {
    const issues = { issues: [{ ...validBlockingIssue, target: { stage: 'analysis' } }] }
    expect(violationsOf(REVIEW_ISSUES_SCHEMA, issues)).toEqual([
      '"value.issues[0].target" must match exactly one oneOf branch (matched 0)',
    ])
  })
})
