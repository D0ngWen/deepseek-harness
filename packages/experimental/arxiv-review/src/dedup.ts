/** arXiv version deduplication by base identifier. @module */

import type { ArxivPaper } from './types.ts'

const VERSION_SUFFIX = /^(.*)v(\d+)$/

/**
 * Merge papers that share a base arXiv ID, keeping the metadata of the highest version.
 * @param papers - parsed papers in API order.
 * @returns unique papers in first-occurrence order, each carrying its newest version's metadata.
 */
export function deduplicatePapers(papers: readonly ArxivPaper[]): ArxivPaper[] {
  const newest = new Map<string, { paper: ArxivPaper; version: number }>()
  for (const paper of papers) {
    const match = VERSION_SUFFIX.exec(paper.arxivId)
    const baseId = match?.[1] ?? paper.arxivId
    const version = Number(match?.[2] ?? 0)
    const existing = newest.get(baseId)
    if (existing === undefined || version > existing.version) {
      newest.set(baseId, { paper, version })
    }
  }
  return [...newest.values()].map(entry => entry.paper)
}
