import { describe, expect, it, vi } from 'vitest'
import { mkdtempSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const settingsState: Record<string, unknown> = {}
const testHome = mkdtempSync(join(tmpdir(), 'inkframe-wb-test-'))
vi.mock('electron', () => ({ app: { getPath: () => testHome } }))
vi.mock('../src/main/services/store', () => ({
  libDir: () => '',
  userDir: () => '',
  getSettings: () => settingsState
}))

const { creditMultiplier, freeWorkBuddyModels, isClaudeModelName, WORKBUDDY_DEFAULT, WORKBUDDY_FALLBACK_MODELS } = await import('../src/shared/workbuddy')
const { workbuddyModel, workbuddyFreeModels } = await import('../src/main/services/agent')
const { workbuddyEnv, workbuddyHome, workbuddyConfigDir } = await import('../src/main/services/tools')

describe('WorkBuddy free model catalogue', () => {
  it('reads credit multipliers from WorkBuddy credits strings and numbers', () => {
    expect(creditMultiplier('x0.00 credits')).toBe(0)
    expect(creditMultiplier('x0.00')).toBe(0)
    expect(creditMultiplier(0)).toBe(0)
    expect(creditMultiplier('x0.10')).toBe(0.1)
    expect(creditMultiplier('x1.62 credits')).toBe(1.62)
    expect(creditMultiplier(undefined)).toBeNull()
    expect(creditMultiplier('free')).toBeNull()
  })

  it('picks only zero-credit tool models, with kimi-k3.2-flash first', () => {
    const list = [
      { id: 'deepseek-v4.1-flash', credits: 'x0.00', supportsToolCall: true },
      { id: 'kimi-k3.2-flash-paid', credits: 'x0.10', supportsToolCall: true },
      { id: 'kimi-k3.2-flash', credits: 'x0.00', supportsToolCall: true },
      { id: 'hy4flash-free', credits: 'x0.00', supportsToolCall: true },
      { id: 'image-only-free', credits: 'x0.00', supportsToolCall: false },
      { id: 'gpt-6-astra', credits: 'x6.67 credits', supportsToolCall: true },
      { id: 'kimi-k3.2-flash', credits: 'x0.00', supportsToolCall: true }
    ]
    expect(freeWorkBuddyModels(list)).toEqual(['kimi-k3.2-flash', 'deepseek-v4.1-flash', 'hy4flash-free'])
    expect(WORKBUDDY_FALLBACK_MODELS[0]).toBe('kimi-k3.2-flash')
  })

  it('respects the cli agent allowed model ids when present', () => {
    const list = [
      { id: 'kimi-k3.2-flash', credits: 'x0.00', supportsToolCall: true },
      { id: 'other-free', credits: 'x0.00', supportsToolCall: true }
    ]
    expect(freeWorkBuddyModels(list, new Set(['kimi-k3.2-flash']))).toEqual(['kimi-k3.2-flash'])
  })

  it('returns a non-empty fallback list even with no files around', async () => {
    const ids = await workbuddyFreeModels()
    expect(ids.length).toBeGreaterThan(0)
    expect(ids[0]).toBe(WORKBUDDY_DEFAULT)
  })
})

describe('WorkBuddy model selection', () => {
  it('maps Claude model names to the configured WorkBuddy main and quick models, and keeps explicit ids', () => {
    settingsState.workbuddyModel = 'kimi-k3.2-flash'
    settingsState.workbuddyQuickModel = 'deepseek-v4.1-flash'
    expect(workbuddyModel('Opus 5.5')).toBe('kimi-k3.2-flash')
    expect(workbuddyModel('Fable 5.1')).toBe('kimi-k3.2-flash')
    expect(workbuddyModel('Sonnet 5.5')).toBe('deepseek-v4.1-flash')
    expect(workbuddyModel('Haiku 5.5')).toBe('deepseek-v4.1-flash')
    expect(workbuddyModel('kimi-k3.2-flash')).toBe('kimi-k3.2-flash')
    expect(workbuddyModel('hy4flash-free')).toBe('hy4flash-free')
    expect(workbuddyModel('')).toBe('kimi-k3.2-flash')
  })

  it('defaults to kimi-k3.2-flash when nothing is configured', () => {
    delete settingsState.workbuddyModel
    delete settingsState.workbuddyQuickModel
    expect(workbuddyModel('Opus 5.5')).toBe('kimi-k3.2-flash')
    expect(workbuddyModel('Haiku 5.5')).toBe('kimi-k3.2-flash')
  })

  it('recognises Claude model names without confusing WorkBuddy ids', () => {
    expect(isClaudeModelName('Haiku 5.5')).toBe(true)
    expect(isClaudeModelName('Codex default')).toBe(true)
    expect(isClaudeModelName('kimi-k3.2-flash')).toBe(false)
  })
})

describe('WorkBuddy isolated environment', () => {
  it('strips parent session/proxy shim variables and points home and config at Inkframe\'s own folder', () => {
    const keys = ['NODE_OPTIONS', 'CODEBUDDY_MCP_CONFIG', 'CODEBUDDY_SESSION_ID', 'WORKBUDDY_CONFIG_DIR'] as const
    const saved = keys.map((k) => process.env[k])
    try {
      process.env.NODE_OPTIONS = '--require C:/Program Files/WorkBuddyAI/shim.cjs'
      process.env.CODEBUDDY_MCP_CONFIG = '{"mcpServers":{"x":{}}}'
      process.env.CODEBUDDY_SESSION_ID = 'parent-session'
      process.env.WORKBUDDY_CONFIG_DIR = 'C:\\Users\\someone\\.workbuddy-ai'
      const env = workbuddyEnv('D:\\work')
      expect(env.NODE_OPTIONS).toBeUndefined()
      expect(env.CODEBUDDY_MCP_CONFIG).toBeUndefined()
      expect(env.CODEBUDDY_SESSION_ID).toBeUndefined()
      expect(env.USERPROFILE).toBe(workbuddyHome())
      expect(env.HOME).toBe(workbuddyHome())
      expect(env.CODEBUDDY_CONFIG_DIR).toBe(workbuddyConfigDir())
      expect(env.WORKBUDDY_CONFIG_DIR).toBe(workbuddyConfigDir())
      expect(env.CODEBUDDY_FORCE_LITE_WB_BUNDLE).toBe('1')
      expect(env.PWD).toBe('D:\\work')
      expect(env.NO_PROXY).toContain('127.0.0.1')
    } finally {
      keys.forEach((k, i) => {
        if (saved[i] === undefined) delete process.env[k]
        else process.env[k] = saved[i]
      })
    }
  })
})
