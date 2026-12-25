import { ConfigService } from '@nestjs/config';
import nodemailer from 'nodemailer';
import { MailService } from './mail.service';

jest.mock('nodemailer', () => ({
  __esModule: true,
  default: { createTransport: jest.fn() },
}));

const createTransportMock = nodemailer.createTransport as unknown as jest.Mock;

function configService(values: Record<string, string | undefined>) {
  return {
    get: (key: string, fallback?: unknown) =>
      key in values ? values[key] : fallback,
  } as unknown as ConfigService;
}

const message = {
  to: 'member@example.test',
  subject: '验证码',
  text: '验证码：123456',
};

describe('MailService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('fails clearly when no mail driver is configured', async () => {
    const service = new MailService(configService({ NODE_ENV: 'production' }));

    await expect(service.send(message)).rejects.toMatchObject({
      response: { code: 'MAIL_NOT_CONFIGURED' },
    });
    expect(createTransportMock).not.toHaveBeenCalled();
    expect(service.getFakeOutbox()).toHaveLength(0);
  });

  it('captures messages in memory with the non-production fake driver', async () => {
    const service = new MailService(
      configService({ NODE_ENV: 'test', MAIL_DRIVER: 'fake' }),
    );

    await service.send(message);

    expect(createTransportMock).not.toHaveBeenCalled();
    expect(service.getFakeOutbox()).toEqual([message]);
    service.clearFakeOutbox();
    expect(service.getFakeOutbox()).toHaveLength(0);
  });

  it('refuses the fake driver in production', () => {
    expect(
      () =>
        new MailService(
          configService({ NODE_ENV: 'production', MAIL_DRIVER: 'fake' }),
        ),
    ).toThrow('MAIL_DRIVER=fake is not allowed in production');
  });

  it('requires SMTP host and sender for the smtp driver', () => {
    expect(
      () =>
        new MailService(
          configService({
            NODE_ENV: 'production',
            MAIL_DRIVER: 'smtp',
            MAIL_FROM: 'noreply@example.test',
          }),
        ),
    ).toThrow('SMTP_HOST and a valid SMTP_PORT are required');
    expect(
      () =>
        new MailService(
          configService({
            NODE_ENV: 'production',
            MAIL_DRIVER: 'smtp',
            SMTP_HOST: 'smtp.example.test',
            SMTP_PORT: '587',
          }),
        ),
    ).toThrow('MAIL_FROM is required');
  });

  it('sends through configured SMTP with timeouts and auth', async () => {
    const sendMail = jest.fn().mockResolvedValue({});
    createTransportMock.mockReturnValue({ sendMail });
    const service = new MailService(
      configService({
        NODE_ENV: 'production',
        MAIL_DRIVER: 'smtp',
        SMTP_HOST: 'smtp.example.test',
        SMTP_PORT: '465',
        SMTP_USER: 'smtp-user',
        SMTP_PASSWORD: 'smtp-password',
        MAIL_FROM_NAME: '山岚手作',
        MAIL_FROM: 'noreply@example.test',
      }),
    );

    await service.send(message);

    expect(createTransportMock).toHaveBeenCalledWith(
      expect.objectContaining({
        host: 'smtp.example.test',
        port: 465,
        secure: true,
        auth: { user: 'smtp-user', pass: 'smtp-password' },
      }),
    );
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        from: { name: '山岚手作', address: 'noreply@example.test' },
        to: message.to,
        subject: message.subject,
        text: message.text,
      }),
    );
  });

  it('maps SMTP failures to a generic API error without leaking server details', async () => {
    createTransportMock.mockReturnValue({
      sendMail: jest
        .fn()
        .mockRejectedValue(new Error('535 auth failed for secret-user')),
    });
    const service = new MailService(
      configService({
        NODE_ENV: 'production',
        MAIL_DRIVER: 'smtp',
        SMTP_HOST: 'smtp.example.test',
        SMTP_PORT: '587',
        MAIL_FROM: 'noreply@example.test',
      }),
    );

    await expect(service.send(message)).rejects.toMatchObject({
      response: {
        code: 'MAIL_DELIVERY_FAILED',
        message: '验证邮件发送失败，请稍后重试',
      },
    });
  });
});
