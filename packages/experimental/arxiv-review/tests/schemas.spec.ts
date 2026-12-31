import { assertObjectJsonSchema, validateJsonSchemaValue, type ObjectJsonSchema } from '@deepseek-ai/dsh-tools'
import { describe, expect, it } from 'vitest'
import { PAPER_CARD_SCHEMA, REVIEW_ISSUES_SCHEMA } from '../src/schemas.ts'
import type { PaperCard, PaperEvidence, ReviewIssue, ReviewIssues } from '../src/types.ts'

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

  it('rejects an evidence source outside the reserved enum', () => {
    const card = { ...validPaperCard, evidence: [{ ...validEvidence, source: 'pdf' }] }
    expect(violationsOf(PAPER_CARD_SCHEMA, card)).toEqual([
      '"value.evidence[0].source" must be one of ["abstract","fulltext"]',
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
