/** Multi-agent arXiv literature review pipeline plugin. */

import z from '@deepseek-ai/schemastery'

/** Cordis plugin name. */
export const name = 'arxiv-review'
/** Services this plugin requires. */
export const inject = []

/** Plugin configuration. */
export interface Config {}

/** Loader schema for plugin configuration. */
export const Config: z<Config> = z.object({})

/** Mount the plugin. */
export function apply(): void {}
