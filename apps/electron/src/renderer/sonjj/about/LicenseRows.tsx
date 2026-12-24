/**
 * Settings → About: the project this app is built on, and its license. Release builds put it there
 * (scripts/apply-branding.ts); a source checkout keeps upstream's name and does not show it.
 */
import { Button } from '@/components/ui/button'
import { SettingsRow } from '@/components/settings'

const HOMEPAGE = 'https://github.com/mr-sonj/sonjj-agents'
const CRAFT_RELEASES = 'https://github.com/craft-ai-agents/craft-agents-oss/releases/tag'

function LinkButton({ url, children }: { url: string; children: string }) {
  return (
    <Button variant="secondary" size="md" onClick={() => window.electronAPI.openUrl(url)}>
      {children}
    </Button>
  )
}

export function LicenseRows({ craftVersion }: { craftVersion: string }) {
  return (
    <>
      <SettingsRow label="Based on Craft Agents" description="By Craft Docs Ltd., which is not affiliated with this app.">
        <LinkButton url={`${CRAFT_RELEASES}/v${craftVersion}`}>{craftVersion}</LinkButton>
      </SettingsRow>
      <SettingsRow label="License" description="Apache License 2.0">
        <div className="flex items-center gap-2">
          <LinkButton url={`${HOMEPAGE}/blob/main/LICENSE`}>License</LinkButton>
          <LinkButton url={`${HOMEPAGE}/blob/main/NOTICE`}>Notices</LinkButton>
        </div>
      </SettingsRow>
    </>
  )
}
