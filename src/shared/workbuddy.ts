// WorkBuddy AI: the free models of the WorkBuddy desktop app, run through its bundled codebuddy CLI (see agent.ts).

/**
 * Kimi-K3.2-Flash: free (x0.00 credits), calls tools and reads pictures, so one model can draw, write and check frames.
 * Offered free models are read live from WorkBuddy's own model cache (product.json there lags behind new releases).
 */
export const WORKBUDDY_DEFAULT = 'kimi-k3.2-flash'
export const WORKBUDDY_QUICK_DEFAULT = 'kimi-k3.2-flash'

/** Offered when WorkBuddy's model cache cannot be read yet, preferred ones first. */
export const WORKBUDDY_FALLBACK_MODELS = ['kimi-k3.2-flash', 'deepseek-v4.1-flash', 'hy4flash-free', 'hy3']

export interface WorkBuddyModelEntry {
  id?: unknown
  name?: unknown
  credits?: unknown
  supportsToolCall?: unknown
  supportsImages?: unknown
}

/** Numeric credit rate from WorkBuddy's credits field ("x0.00 credits", "x0.00", 0...); null when unknown. */
export function creditMultiplier(credits: unknown): number | null {
  if (typeof credits === 'number') return Number.isFinite(credits) ? credits : null
  if (typeof credits !== 'string') return null
  const m = credits.trim().match(/^x\s*([\d.]+)/i) ?? credits.trim().match(/^([\d.]+)/)
  return m ? Number(m[1]) : null
}

/** Claude model names Inkframe passes for small jobs; WorkBuddy maps them to its own models in workbuddyModel(). */
export const isClaudeModelName = (model: string) => /^(Opus|Sonnet|Haiku|Fable)\b/i.test(model) || model.startsWith('claude-') || model === 'Codex default'

/**
 * Free models (0 credits) that can call tools (drawing scenes, reading frame pictures). When allowedIds is given (the
 * model list WorkBuddy allows for its cli agent), only those ids are kept. Preferred defaults come first.
 */
export function freeWorkBuddyModels(models: WorkBuddyModelEntry[], allowedIds?: Set<string> | null): string[] {
  const ids: string[] = []
  for (const m of models ?? []) {
    if (!m || typeof m.id !== 'string' || !m.id.trim()) continue
    const id = m.id.trim()
    if (m.supportsToolCall === false) continue
    if (creditMultiplier(m.credits) !== 0) continue
    if (allowedIds && !allowedIds.has(id)) continue
    if (!ids.includes(id)) ids.push(id)
  }
  const rank = (id: string) => {
    const i = WORKBUDDY_FALLBACK_MODELS.indexOf(id)
    return i === -1 ? 100 : i
  }
  return ids.slice().sort((a, b) => rank(a) - rank(b))
}
