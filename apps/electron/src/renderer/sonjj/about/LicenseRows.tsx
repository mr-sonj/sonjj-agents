/**
 * Settings → About: the app's license and notices. Release builds put it there
 * (scripts/apply-branding.ts); a source checkout keeps upstream's name and does not show it.
 */
import { Button } from '@/components/ui/button'
import { SettingsRow } from '@/components/settings'

const HOMEPAGE = 'https://github.com/mr-sonj/sonjj-agents'

function LinkButton({ url, children }: { url: string; children: string }) {
  return (
    <Button variant="secondary" size="md" onClick={() => window.electronAPI.openUrl(url)}>
      {children}
    </Button>
  )
}

export function LicenseRows() {
  return (
    <SettingsRow label="License" description="Apache License 2.0">
      <div className="flex items-center gap-2">
        <LinkButton url={`${HOMEPAGE}/blob/main/LICENSE`}>License</LinkButton>
        <LinkButton url={`${HOMEPAGE}/blob/main/NOTICE`}>Notices</LinkButton>
      </div>
    </SettingsRow>
  )
}
