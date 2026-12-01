// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ verify: vi.fn(), resync: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('google-auth-library', () => ({
  OAuth2Client: class {
    verifyIdToken = mocks.verify;
  },
}));
vi.mock('@/lib/business/iap/config.server', () => ({
  googlePlayConfig: () => ({ packageName: 'com.solco.test' }),
}));
vi.mock('@/lib/business/iap/entitlement.server', () => ({
  resyncIapSubscription: mocks.resync,
}));

import { POST } from '@/app/api/solco-pro/iap/google/notifications/route';

const audience = 'https://solco.test/api/solco-pro/iap/google/notifications';
const email = 'push@example.iam.gserviceaccount.com';

function notification(token?: string, packageName = 'com.solco.test') {
  const data = Buffer.from(
    JSON.stringify({
      packageName,
      subscriptionNotification: { purchaseToken: 'test-purchase' },
    }),
  ).toString('base64');
  return new Request(audience, {
    method: 'POST',
    headers: token ? { authorization: `Bearer ${token}` } : {},
    body: JSON.stringify({ message: { data } }),
  });
}

beforeEach(() => {
  vi.stubEnv('GOOGLE_PLAY_RTDN_AUDIENCE', audience);
  vi.stubEnv('GOOGLE_PLAY_RTDN_SERVICE_ACCOUNT', email);
  mocks.verify.mockReset();
  mocks.resync.mockReset();
});

afterEach(() => vi.unstubAllEnvs());

describe('Google Play notifications', () => {
  it('rejects missing credentials and fails closed on incomplete configuration', async () => {
    expect((await POST(notification())).status).toBe(403);
    vi.stubEnv('GOOGLE_PLAY_RTDN_AUDIENCE', '');
    expect((await POST(notification('test-id-token'))).status).toBe(503);
    expect(mocks.verify).not.toHaveBeenCalled();
    expect(mocks.resync).not.toHaveBeenCalled();
  });

  it('rejects an invalid token and an unexpected service account', async () => {
    mocks.verify.mockRejectedValueOnce(new Error('invalid JWT'));
    expect((await POST(notification('test-id-token'))).status).toBe(403);
    mocks.verify.mockResolvedValueOnce({
      getPayload: () => ({ email: 'other@example.com', email_verified: true }),
    });
    expect((await POST(notification('test-id-token'))).status).toBe(403);
    expect(mocks.resync).not.toHaveBeenCalled();
  });

  it('passes the expected audience to verification and resyncs only its own package', async () => {
    mocks.verify.mockResolvedValue({ getPayload: () => ({ email, email_verified: true }) });
    expect((await POST(notification('test-id-token', 'com.other.app'))).status).toBe(200);
    expect(mocks.resync).not.toHaveBeenCalled();
    expect((await POST(notification('test-id-token'))).status).toBe(200);
    expect(mocks.verify).toHaveBeenCalledWith({ idToken: 'test-id-token', audience });
    expect(mocks.resync).toHaveBeenCalledWith('google', 'test-purchase');
  });
});
