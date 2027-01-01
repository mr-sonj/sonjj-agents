/**
 * Automations Atom
 *
 * Simple atom for storing parsed workspace automations.
 * AppShell populates this when automations.json is loaded from the workspace root.
 * MainContentPanel reads from it for automation detail display.
 */

import { atom } from 'jotai'
import type { AutomationListItem } from '../components/automations/types'

/**
 * Atom to store the current workspace's parsed automations.
 * AppShell loads automations.json, parses via parseAutomationsConfig(), and sets this atom.
 */
export const automationsAtom = atom<AutomationListItem[]>([])

/**
 * Problems in automations.json that no listed automation shows (the whole file
 * isn't valid JSON, an event value isn't a list, …). Row-level problems ride on
 * AutomationListItem.issues. The list panel shows these in its banner.
 */
export const automationLoadIssuesAtom = atom<string[]>([])

/**
 * Whether automationsAtom holds every automation of the workspace. False until it was read, and while
 * automations.json or a part of it can't be: one that is missing then may still exist.
 */
export const automationsCompleteAtom = atom(false)
