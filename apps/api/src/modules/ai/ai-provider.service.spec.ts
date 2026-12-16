import { BadGatewayException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AiProviderService } from './ai-provider.service';

describe('AiProviderService', () => {
  const originalFetch = global.fetch;
  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  function service(values: Record<string, string | undefined>) {
    return new AiProviderService({
      get: (key: string, fallback?: string) => values[key] ?? fallback,
    } as unknown as ConfigService);
  }

  it('fails with a stable error when no API key is configured', async () => {
    await expect(
      service({}).chat([{ role: 'user', content: 'hello' }]),
    ).rejects.toThrow(ServiceUnavailableException);
  });

  it('calls the OpenAI-compatible endpoint and returns message content', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: '  建议回复  ' } }],
      }),
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    const result = await service({
      AI_API_KEY: 'test-key',
      AI_API_BASE_URL: 'https://llm.example.test/v1/',
      AI_MODEL: 'test-model',
    }).chat([{ role: 'user', content: 'hello' }]);

    expect(result).toEqual({ content: '建议回复', model: 'test-model' });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://llm.example.test/v1/chat/completions',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer test-key',
        }),
      }),
    );
  });

  it('maps provider HTTP failures to BadGatewayException', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 429,
    }) as unknown as typeof fetch;

    await expect(
      service({ AI_API_KEY: 'test-key' }).chat([
        { role: 'user', content: 'hello' },
      ]),
    ).rejects.toThrow(BadGatewayException);
  });
});
