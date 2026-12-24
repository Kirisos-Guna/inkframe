import { useEffect, useState } from 'react'
import { WORKBUDDY_DEFAULT, isClaudeModelName } from '@shared/workbuddy'

let cached: { list: string[]; at: number } | null = null
/** How long a read list is reused: short, so a free model WorkBuddy has just released shows up straight away. */
const FRESH = 2 * 60_000

/** WorkBuddy's free models, read from WorkBuddy's model catalogue every time a picker opens. */
export function useWorkBuddyModels(extra?: string) {
  const [list, setList] = useState<string[]>(cached?.list ?? [WORKBUDDY_DEFAULT])
  useEffect(() => {
    if (cached && Date.now() - cached.at < FRESH) return
    window.api.workbuddy
      .models()
      .then((m) => {
        cached = { list: m.length ? m : [WORKBUDDY_DEFAULT], at: Date.now() }
        setList(cached.list)
      })
      .catch(() => {})
  }, [])
  // A model chosen earlier that is no longer listed still shows, so the choice is not silently lost.
  return extra && !isClaudeModelName(extra) && !list.includes(extra) ? [extra, ...list] : list
}
