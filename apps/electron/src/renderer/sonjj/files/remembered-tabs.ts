/** Which files were open, for when the app is opened again. Paths only: what is typed is on disk. */

export interface RememberedTabs { paths: string[]; active: string | null }

export interface TabMemory {
  read: () => RememberedTabs
  write: (tabs: RememberedTabs) => void
}

export function tabMemory(workspaceId: string): TabMemory {
  const key = `sonjj-files-tabs:${workspaceId}`
  return {
    read() {
      try {
        const { paths, active } = JSON.parse(localStorage.getItem(key) ?? '{}')
        return {
          paths: Array.isArray(paths) ? [...new Set(paths.filter(path => typeof path === 'string'))] : [],
          active: typeof active === 'string' ? active : null,
        }
      } catch {
        return { paths: [], active: null }
      }
    },
    write(tabs) {
      try {
        localStorage.setItem(key, JSON.stringify(tabs))
      } catch {
        // Full, or not there: the tabs are only not remembered
      }
    },
  }
}
