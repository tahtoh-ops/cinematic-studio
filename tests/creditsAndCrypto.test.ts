import { beforeAll, describe, expect, it } from 'vitest';
import {
  assertSafeOutboundUrl,
  decryptSecret,
  encryptSecret,
  maskApiKey,
} from '../server/security/crypto.ts';
import {
  getCreditDashboard,
  getCreditPolicy,
  refundCredits,
  reserveCredits,
  settleCredits,
  updateCreditPolicy,
  upsertRateCardEntry,
  listRateCard,
} from '../server/credits/creditService.ts';
import { getDb } from '../server/database/store.ts';

describe('Encryption, SSRF Guards, and Atomic Credit Ledger', () => {
  beforeAll(() => {
    process.env.MASTER_KEY_SECRET = 'vitest-master-encryption-secret-key-2026';
    getDb();
  });

  it('encrypts and decrypts user API keys with AES-256-GCM without leaking plaintext', () => {
    const rawKey = 'sk-test-super-secret-987654';
    const enc = encryptSecret(rawKey);
    expect(enc.ciphertext).not.toContain(rawKey);
    expect(enc.maskedSuffix).toBe('••••••••7654');
    expect(maskApiKey(rawKey)).toBe('••••••••7654');
    const dec = decryptSecret(enc);
    expect(dec).toBe(rawKey);
  });

  it('blocks SSRF metadata and private IP endpoints for cloud providers', () => {
    expect(() => assertSafeOutboundUrl('http://169.254.169.254/latest/meta-data')).toThrow();
    expect(() => assertSafeOutboundUrl('https://127.0.0.1:8080/v1')).toThrow();
    expect(() => assertSafeOutboundUrl('https://10.0.0.5/v1')).toThrow();
    expect(() => assertSafeOutboundUrl('https://192.168.1.10/v1')).toThrow();
    expect(() => assertSafeOutboundUrl('http://api.example.com/v1')).toThrow();
    const safe = assertSafeOutboundUrl('https://api.openai.com/v1/models');
    expect(safe.hostname).toBe('api.openai.com');
  });

  it('atomically reserves, settles unused remainder, refunds on failure, and blocks quota overrun', () => {
    const testUid = `vitest-user-${Date.now()}`;
    const originalPolicy = getCreditPolicy();
    try {
      updateCreditPolicy({ daily_limit: 10, weekly_limit: 20 });

      const r1 = reserveCredits({
        userId: testUid,
        taskType: 'scriptwriting',
        providerId: 'gemini',
        modelId: 'gemini-4-hydrogen',
        estimatedCredits: 6,
        note: 'Reserve 6',
      });
      // Settle only 2.5 -> 3.5 credits effectively returned to quota
      settleCredits(r1.reservationId, { creditsFinal: 2.5, inputTokens: 400, outputTokens: 200 });

      const dashAfterSettle = getCreditDashboard(testUid);
      expect(dashAfterSettle.dailyUsed).toBe(2.5);
      expect(dashAfterSettle.dailyRemaining).toBe(7.5);

      // Reserve 5, then refund on failure
      const r2 = reserveCredits({
        userId: testUid,
        taskType: 'image-generation',
        providerId: 'gemini',
        modelId: 'gemini-3.1-flash-lite-image',
        estimatedCredits: 5,
        note: 'Reserve 5',
      });
      refundCredits(r2.reservationId, 'Simulated failure');
      expect(getCreditDashboard(testUid).dailyUsed).toBe(2.5);

      // Exceed remaining daily allowance (7.5 left, request 9)
      expect(() =>
        reserveCredits({
          userId: testUid,
          taskType: 'render',
          providerId: 'cinematic-code',
          modelId: 'ffmpeg',
          estimatedCredits: 9,
          note: 'Overrun attempt',
        })
      ).toThrow(/Daily internal credit quota exceeded/);
    } finally {
      updateCreditPolicy({
        daily_limit: originalPolicy.daily_limit,
        weekly_limit: originalPolicy.weekly_limit,
      });
    }
  });

  it('persists editable model rate card entries', () => {
    const entry = upsertRateCardEntry({
      provider_id: 'custom',
      model_id: 'vitest-model-1',
      display_name: 'Vitest Model',
      pricing_unit: '1M-tokens',
      input_rate_usd: 0.25,
      output_rate_usd: 0.75,
      credit_weight: 1.8,
      is_estimate: 1,
      pricing_source: 'Unit test entry',
    });
    expect(entry.credit_weight).toBe(1.8);
    expect(listRateCard().some((r) => r.model_id === 'vitest-model-1')).toBe(true);
  });
});
