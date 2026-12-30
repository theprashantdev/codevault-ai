import { describe, expect, it, vi } from 'vitest';
import {
  AdvisoryError,
  redactSecret,
  requestAdvisoryAnalysis,
  validateProviderPayload,
} from '../../src/core/advisory';
import { OPENROUTER_ENDPOINT, OPENROUTER_MAX_RESPONSE_BYTES } from '../../src/core/constants';

const SYNTHETIC_KEY = 'sk-or-v1-synthetic-unit-test-placeholder-0000';

function makeEnvelope(innerPayload: unknown, model = 'openai/gpt-4o-mini'): unknown {
  return {
    model,
    choices: [
      {
        message: {
          content: JSON.stringify(innerPayload),
        },
      },
    ],
  };
}

describe('advisory client and validation', () => {
  it('refuses transmission without explicit user consent', async () => {
    const fetchSpy = vi.fn();
    await expect(
      requestAdvisoryAnalysis({
        code: 'export const x = 1;',
        language: 'javascript',
        apiKey: SYNTHETIC_KEY,
        consentGranted: false,
        fetchImpl: fetchSpy as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({ code: 'consent-required' });

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('validates API key presence and prefix before network call', async () => {
    const fetchSpy = vi.fn();
    await expect(
      requestAdvisoryAnalysis({
        code: 'export const x = 1;',
        language: 'javascript',
        apiKey: '',
        consentGranted: true,
        fetchImpl: fetchSpy as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({ code: 'missing-key' });

    await expect(
      requestAdvisoryAnalysis({
        code: 'export const x = 1;',
        language: 'javascript',
        apiKey: 'wrong-prefix-12345',
        consentGranted: true,
        fetchImpl: fetchSpy as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({ code: 'invalid-key-format' });

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('calls only the fixed OpenRouter endpoint and validates a compliant response', async () => {
    const envelope = makeEnvelope({
      summary: 'Simple constant export with no obvious dynamic sinks.',
      observations: [
        {
          category: 'maintainability',
          note: 'Consider adding JSDoc if this constant is part of a public API.',
          evidenceLine: 1,
        },
      ],
      followUpChecks: ['Verify consumers expect a numeric value.'],
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toBe(OPENROUTER_ENDPOINT);
      return new Response(JSON.stringify(envelope), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const result = await requestAdvisoryAnalysis({
      code: 'export const count = 1;\n',
      language: 'javascript',
      apiKey: SYNTHETIC_KEY,
      consentGranted: true,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.provider).toBe('openrouter');
    expect(result.observations).toHaveLength(1);
    expect(result.observations[0]?.evidenceLine).toBe(1);
  });

  it('rejects malformed, wrapped, oversized, or schema-invalid provider responses', () => {
    expect(() => validateProviderPayload(null, 5)).toThrow(AdvisoryError);
    expect(() => validateProviderPayload({ choices: [] }, 5)).toThrow(AdvisoryError);
    expect(() =>
      validateProviderPayload({ choices: [{ message: { content: 'not json {nope}' } }] }, 5),
    ).toThrow(AdvisoryError);
    expect(() =>
      validateProviderPayload(
        {
          choices: [
            {
              message: {
                content: 'Here is JSON:\n{"summary":"x","observations":[],"followUpChecks":[]}',
              },
            },
          ],
        },
        5,
      ),
    ).toThrow(AdvisoryError);
    expect(() =>
      validateProviderPayload(
        makeEnvelope({
          summary: 'ok',
          observations: [{ category: 'bogus-category', note: 'bad', evidenceLine: 1 }],
          followUpChecks: [],
        }),
        5,
      ),
    ).toThrow(AdvisoryError);
    expect(() =>
      validateProviderPayload(
        makeEnvelope({
          summary: 'ok',
          observations: [{ category: 'edge-case', note: 'out of range', evidenceLine: 99 }],
          followUpChecks: [],
        }),
        5,
      ),
    ).toThrow(AdvisoryError);

    const huge = 'a'.repeat(OPENROUTER_MAX_RESPONSE_BYTES + 10);
    expect(() =>
      validateProviderPayload({ choices: [{ message: { content: huge } }] }, 5),
    ).toThrow(/maximum allowed size/i);
  });

  it('handles provider timeouts via AbortController', async () => {
    const fetchMock = vi.fn(
      (_url: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const abortErr = new Error('aborted');
            abortErr.name = 'AbortError';
            reject(abortErr);
          });
        }),
    );

    await expect(
      requestAdvisoryAnalysis({
        code: 'export const slow = true;',
        language: 'javascript',
        apiKey: SYNTHETIC_KEY,
        consentGranted: true,
        timeoutMs: 25,
        fetchImpl: fetchMock as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({ code: 'timeout' });
  });

  it('redacts API keys from network error messages', async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error(`Failed request using token ${SYNTHETIC_KEY}`);
    });

    try {
      await requestAdvisoryAnalysis({
        code: 'export const x = 1;',
        language: 'javascript',
        apiKey: SYNTHETIC_KEY,
        consentGranted: true,
        fetchImpl: fetchMock as unknown as typeof fetch,
      });
      expect.fail('Expected requestAdvisoryAnalysis to reject');
    } catch (err) {
      expect(err).toBeInstanceOf(AdvisoryError);
      expect((err as Error).message).not.toContain(SYNTHETIC_KEY);
      expect((err as Error).message).toContain('[REDACTED]');
    }

    expect(redactSecret('Bearer sk-or-v1-abcDEF123_456', 'other')).toBe('Bearer [REDACTED]');
  });

  it('preserves hostile HTML strings in validated output as plain data without executing', () => {
    const hostile = '<img src="x" onerror="window.__xss=1"><script>alert(1)</script>';
    const result = validateProviderPayload(
      makeEnvelope({
        summary: hostile,
        observations: [{ category: 'security-risk', note: hostile, evidenceLine: 1 }],
        followUpChecks: [hostile],
      }),
      3,
    );
    expect(result.summary).toBe(hostile);
  });
});
