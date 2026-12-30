// Slack reads its client id at module load, so configure it before anything
// imports the Slack module. `.isolated.ts`: the root test script runs this file
// in its own process, because a shared module cache from another test file
// would already hold an unconfigured Slack module.
process.env.SLACK_OAUTH_CLIENT_ID = 'slack-test-client';
process.env.SLACK_OAUTH_CLIENT_SECRET = 'slack-test-secret';

import { describe, expect, it } from 'bun:test';
import type { LoadedSource, FolderSourceConfig } from '../types.ts';

const { SourceCredentialManager } = await import('../credential-manager.ts');
const { SLACK_LEGACY_RELAY_CALLBACK_URL, slackLegacyRelayPortForReturnTo, slackLegacyRelayRedirectUri } = await import('../../auth/slack-oauth.ts');

function createSlackSource(): LoadedSource {
  return {
    config: {
      id: 'slack-id',
      slug: 'slack',
      name: 'Slack',
      type: 'api',
      provider: 'slack',
      enabled: true,
      api: {
        baseUrl: 'https://slack.com/api/',
        authType: 'oauth',
      },
    } as FolderSourceConfig,
    guide: null,
    folderPath: '/tmp/test/sources/slack',
    workspaceRootPath: '/tmp/test',
    workspaceId: 'test-workspace',
  };
}

// Regression for craft-agents-oss#1068: since the generic OAuth relay was
// introduced, desktop Slack flows sent redirect_uri=https://thecraftagents.com/auth/callback,
// which the Slack app does not have registered, so Slack rejected the request
// before consent.
describe('slackLegacyRelayPortForReturnTo', () => {
  it('accepts the desktop callback server target', () => {
    expect(slackLegacyRelayPortForReturnTo('http://localhost:6477/callback')).toBe(6477);
    expect(slackLegacyRelayPortForReturnTo('http://127.0.0.1:8914/callback')).toBe(8914);
  });

  it('rejects targets the legacy relay cannot serve', () => {
    expect(slackLegacyRelayPortForReturnTo('https://ghalmos.craftdocs-cf-t1.com/api/oauth/callback')).toBeUndefined();
    expect(slackLegacyRelayPortForReturnTo('http://localhost:6477/oauth/callback')).toBeUndefined();
    expect(slackLegacyRelayPortForReturnTo('http://localhost/callback')).toBeUndefined();
    expect(slackLegacyRelayPortForReturnTo('http://localhost:80/callback')).toBeUndefined();
    expect(slackLegacyRelayPortForReturnTo('https://localhost:6477/callback')).toBeUndefined();
    expect(slackLegacyRelayPortForReturnTo('not a url')).toBeUndefined();
    expect(slackLegacyRelayPortForReturnTo(undefined)).toBeUndefined();
  });

  it('builds the registered relay redirect for a port', () => {
    expect(slackLegacyRelayRedirectUri(6477)).toBe(`${SLACK_LEGACY_RELAY_CALLBACK_URL}?port=6477`);
  });
});

describe('SourceCredentialManager.prepareOAuth for Slack', () => {
  const credManager = new SourceCredentialManager();

  it.each([
    'http://localhost:6477/callback',
    'https://webui.example.com/api/oauth/callback',
  ])('returns straight to %s', async (callbackUrl) => {
    const result = await credManager.prepareOAuth(createSlackSource(), { callbackUrl });

    expect(result.provider).toBe('slack');
    expect(result.redirectUri).toBe(callbackUrl);
    const authUrl = new URL(result.authUrl);
    expect(authUrl.origin + authUrl.pathname).toBe('https://slack.com/oauth/v2/authorize');
    expect(authUrl.searchParams.get('redirect_uri')).toBe(callbackUrl);
    expect(authUrl.searchParams.get('client_id')).toBe('slack-test-client');
    expect(authUrl.searchParams.get('state')).toBe(result.state);
  });
});
