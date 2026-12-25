import {
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer, { type Transporter } from 'nodemailer';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

type MailDriver = 'smtp' | 'fake' | 'disabled';

@Injectable()
export class MailService {
  private readonly driver: MailDriver;
  private readonly transporter: Transporter | null = null;
  private readonly from: string;
  private readonly fromName: string;
  private readonly fakeOutbox: MailMessage[] = [];

  constructor(private readonly config: ConfigService) {
    const rawDriver = (this.config.get<string>('MAIL_DRIVER') ?? '')
      .trim()
      .toLowerCase();
    const env = (
      this.config.get<string>('NODE_ENV') ??
      process.env.NODE_ENV ??
      ''
    ).toLowerCase();
    this.from = (this.config.get<string>('MAIL_FROM') ?? '').trim();
    this.fromName =
      (this.config.get<string>('MAIL_FROM_NAME') ?? '').trim() || '山岚手作';

    if (!rawDriver) {
      this.driver = 'disabled';
      return;
    }
    if (rawDriver === 'fake') {
      if (env === 'production') {
        throw new Error('MAIL_DRIVER=fake is not allowed in production');
      }
      this.driver = 'fake';
      return;
    }
    if (rawDriver !== 'smtp') {
      throw new Error(
        `Unsupported MAIL_DRIVER "${rawDriver}"; use "smtp" or (non-production) "fake"`,
      );
    }

    const host = (this.config.get<string>('SMTP_HOST') ?? '').trim();
    const port = Number(this.config.get<string>('SMTP_PORT') ?? 587);
    if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error(
        'SMTP_HOST and a valid SMTP_PORT are required when MAIL_DRIVER=smtp',
      );
    }
    if (!this.from) {
      throw new Error('MAIL_FROM is required when MAIL_DRIVER=smtp');
    }
    const secureSetting = (
      this.config.get<string>('SMTP_SECURE') ?? ''
    )
      .trim()
      .toLowerCase();
    const secure = secureSetting
      ? secureSetting === 'true' || secureSetting === '1'
      : port === 465;
    const user = (this.config.get<string>('SMTP_USER') ?? '').trim();
    const pass = this.config.get<string>('SMTP_PASSWORD') ?? '';

    this.transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      ...(user ? { auth: { user, pass } } : {}),
      connectionTimeout: Number(
        this.config.get<string>('SMTP_CONNECTION_TIMEOUT_MS') ?? 10000,
      ),
      greetingTimeout: Number(
        this.config.get<string>('SMTP_GREETING_TIMEOUT_MS') ?? 10000,
      ),
      socketTimeout: Number(
        this.config.get<string>('SMTP_SOCKET_TIMEOUT_MS') ?? 15000,
      ),
    });
    this.driver = 'smtp';
  }

  async send(message: MailMessage): Promise<void> {
    if (this.driver === 'disabled') {
      throw new ServiceUnavailableException({
        code: 'MAIL_NOT_CONFIGURED',
        message: '邮件服务尚未配置，暂时无法发送邮箱验证码',
      });
    }
    if (this.driver === 'fake') {
      this.fakeOutbox.push({
        to: message.to,
        subject: message.subject,
        text: message.text,
        ...(message.html ? { html: message.html } : {}),
      });
      return;
    }
    try {
      await this.transporter!.sendMail({
        from: { name: this.fromName, address: this.from },
        to: message.to,
        subject: message.subject,
        text: message.text,
        ...(message.html ? { html: message.html } : {}),
      });
    } catch {
      // Never include SMTP server details in API errors or logs.
      throw new ServiceUnavailableException({
        code: 'MAIL_DELIVERY_FAILED',
        message: '验证邮件发送失败，请稍后重试',
      });
    }
  }

  /**
   * Test-only visibility into messages captured by the fake adapter. Never
   * expose this through an HTTP endpoint.
   */
  getFakeOutbox(): readonly MailMessage[] {
    return this.fakeOutbox;
  }

  clearFakeOutbox(): void {
    this.fakeOutbox.length = 0;
  }
}
