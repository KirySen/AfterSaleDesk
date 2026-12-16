import {
  BadGatewayException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface AiMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

@Injectable()
export class AiProviderService {
  constructor(private readonly config: ConfigService) {}

  get defaultModel(): string {
    return this.config.get<string>('AI_MODEL', 'gpt-4o-mini');
  }

  isConfigured(): boolean {
    return Boolean(this.config.get<string>('AI_API_KEY'));
  }

  async chat(messages: AiMessage[]): Promise<{
    content: string;
    model: string;
  }> {
    const apiKey = this.config.get<string>('AI_API_KEY');
    if (!apiKey) {
      throw new ServiceUnavailableException({
        code: 'AI_NOT_CONFIGURED',
        message: 'AI provider is not configured',
      });
    }

    const baseUrl = this.config
      .get<string>('AI_API_BASE_URL', 'https://api.openai.com/v1')
      .replace(/\/+$/, '');
    const model = this.defaultModel;
    let response: Response;
    try {
      response = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ model, messages, temperature: 0.2 }),
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new BadGatewayException({
        code: 'AI_PROVIDER_UNAVAILABLE',
        message: 'AI provider is unavailable',
      });
    }

    if (!response.ok) {
      throw new BadGatewayException({
        code: 'AI_PROVIDER_ERROR',
        message: `AI provider returned HTTP ${response.status}`,
      });
    }

    const body = (await response.json().catch(() => undefined)) as
      | { choices?: Array<{ message?: { content?: string } }> }
      | undefined;
    const content = body?.choices?.[0]?.message?.content?.trim();
    if (!content) {
      throw new BadGatewayException({
        code: 'AI_PROVIDER_ERROR',
        message: 'AI provider returned an empty response',
      });
    }
    return { content, model };
  }
}
