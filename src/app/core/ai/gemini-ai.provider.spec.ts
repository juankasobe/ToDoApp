import { TestBed } from '@angular/core/testing';

import { AI_PROVIDER_ERROR_CODE } from './ai-provider.port';
import { AI_SECURITY_ERROR_CODE } from './ai-security.guard';
import {
  GeminiAiProvider,
  GEMINI_CLIENT_FACTORY,
  GeminiInteractionsClient,
  NETWORK_STATUS_CHECKER,
} from './gemini-ai.provider';
import { SECRET_STORE_KEY, SecretStorePort } from './secret-store.port';

describe('GeminiAiProvider', () => {
  let secretStore: jasmine.SpyObj<SecretStorePort>;
  let createSpy: jasmine.Spy;
  let onlineFlag: boolean;
  let provider: GeminiAiProvider;
  const validConsent = { enabled: true, grantedAt: '2026-12-14T12:00:00.000Z' };

  beforeEach(() => {
    onlineFlag = true;
    secretStore = jasmine.createSpyObj<SecretStorePort>('SecretStorePort', [
      'setSecret',
      'getSecret',
      'deleteSecret',
      'hasSecret',
      'isHardwareBacked',
    ]);
    secretStore.getSecret.and.resolveTo('AIzaFakeUnitTestKey123456789012');
    secretStore.hasSecret.and.resolveTo(true);

    createSpy = jasmine.createSpy('interactions.create').and.resolveTo({
      output_text: '{"ok":true}',
      steps: [],
    });

    const mockClient: GeminiInteractionsClient = {
      interactions: {
        create: createSpy,
      },
    };

    TestBed.configureTestingModule({
      providers: [
        GeminiAiProvider,
        { provide: SecretStorePort, useValue: secretStore },
        { provide: GEMINI_CLIENT_FACTORY, useValue: async () => mockClient },
        { provide: NETWORK_STATUS_CHECKER, useValue: () => onlineFlag },
      ],
    });

    provider = TestBed.inject(GeminiAiProvider);
  });

  it('calls interactions.create with store: false and JSON response_format, reading output_text or model steps', async () => {
    createSpy.and.resolveTo({
      output_text: '',
      steps: [
        {
          type: 'model_output',
          content: [{ type: 'text', text: '{"title":"Buy coffee"}' }],
        },
      ],
    });

    const response = await provider.generateStructuredJson<{ title: string }>({
      scope: 'quick_capture',
      model: 'gemini-3.8-flash',
      systemInstruction: 'Extract task JSON',
      input: 'Buy coffee tomorrow',
      consent: validConsent,
      responseSchema: { type: 'object' },
    });

    expect(response).toEqual({
      providerId: 'gemini',
      model: 'gemini-3.8-flash',
      data: { title: 'Buy coffee' },
    });
    expect(createSpy).toHaveBeenCalledWith(
      {
        model: 'gemini-3.8-flash',
        system_instruction: 'Extract task JSON',
        input: 'Buy coffee tomorrow',
        store: false,
        generation_config: {
          thinking_level: 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: { type: 'object' },
        },
      },
      jasmine.objectContaining({ timeout_ms: 45000 }),
    );
  });

  it('uses minimal thinking level and 45s timeout for testConnection', async () => {
    await provider.testConnection('gemini-3.8-flash');

    expect(createSpy).toHaveBeenCalledWith(
      jasmine.objectContaining({
        model: 'gemini-3.8-flash',
        store: false,
        generation_config: { thinking_level: 'minimal' },
      }),
      jasmine.objectContaining({ timeout_ms: 45000 }),
    );
  });

  it('forwards custom thinkingLevel when provided in structured requests', async () => {
    await provider.generateStructuredJson<{ ok: boolean }>({
      scope: 'task_breakdown',
      model: 'gemini-3.8-flash',
      systemInstruction: 'Break down task',
      input: '{"title":"Plan trip"}',
      consent: validConsent,
      thinkingLevel: 'medium',
      responseSchema: { type: 'object' },
    });

    expect(createSpy).toHaveBeenCalledWith(
      jasmine.objectContaining({
        generation_config: { thinking_level: 'medium' },
      }),
      jasmine.objectContaining({ timeout_ms: 45000 }),
    );
  });

  it('blocks calls without consent, when offline, or when API key is missing', async () => {
    await expectAsync(
      provider.generateStructuredJson({
        scope: 'quick_capture',
        model: 'gemini-3.8-flash',
        systemInstruction: 'sys',
        input: 'hello',
        consent: { enabled: false, grantedAt: null },
        responseSchema: { type: 'object' },
      }),
    ).toBeRejectedWithError(AI_SECURITY_ERROR_CODE.CONSENT_REQUIRED);

    onlineFlag = false;
    await expectAsync(
      provider.generateStructuredJson({
        scope: 'quick_capture',
        model: 'gemini-3.8-flash',
        systemInstruction: 'sys',
        input: 'hello',
        consent: validConsent,
        responseSchema: { type: 'object' },
      }),
    ).toBeRejectedWithError(AI_PROVIDER_ERROR_CODE.OFFLINE);

    onlineFlag = true;
    secretStore.getSecret.and.resolveTo(null);
    await expectAsync(
      provider.generateStructuredJson({
        scope: 'quick_capture',
        model: 'gemini-3.8-flash',
        systemInstruction: 'sys',
        input: 'hello',
        consent: validConsent,
        responseSchema: { type: 'object' },
      }),
    ).toBeRejectedWithError(AI_PROVIDER_ERROR_CODE.NOT_CONFIGURED);
    expect(secretStore.getSecret).toHaveBeenCalledWith(SECRET_STORE_KEY.AI_API_KEY);
  });

  it('maps 401/403, 429, malformed JSON, and timeouts cleanly without leaking secrets', async () => {
    createSpy.and.rejectWith(Object.assign(new Error('API key not valid AIzaFakeUnitTestKey123456789012'), { statusCode: 401 }));
    await expectAsync(provider.testConnection('gemini-3.8-flash')).toBeRejectedWithError(AI_PROVIDER_ERROR_CODE.INVALID_API_KEY);

    createSpy.and.rejectWith(Object.assign(new Error('Too many requests'), { statusCode: 429 }));
    await expectAsync(provider.testConnection('gemini-3.5-flash-lite')).toBeRejectedWithError(AI_PROVIDER_ERROR_CODE.RATE_LIMITED);

    createSpy.and.resolveTo({ output_text: 'not-json', steps: [] });
    await expectAsync(
      provider.generateStructuredJson({
        scope: 'quick_capture',
        model: 'gemini-3.8-flash',
        systemInstruction: 'sys',
        input: 'hello',
        consent: validConsent,
        responseSchema: { type: 'object' },
      }),
    ).toBeRejectedWithError(AI_PROVIDER_ERROR_CODE.INVALID_RESPONSE);

    createSpy.and.callFake(() => new Promise(() => undefined));
    await expectAsync(
      provider.generateStructuredJson({
        scope: 'quick_capture',
        model: 'gemini-3.8-flash',
        systemInstruction: 'sys',
        input: 'hello',
        consent: validConsent,
        guardrails: { maxTaskItems: 25, maxPayloadBytes: 16384, timeoutMs: 10 },
        responseSchema: { type: 'object' },
      }),
    ).toBeRejectedWithError(AI_PROVIDER_ERROR_CODE.TIMEOUT);
  });
});
