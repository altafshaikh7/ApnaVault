import { it, expect, vi } from 'vitest';
import { EmailService } from '../services/emailService.js';
const send = vi.hoisted(() => vi.fn());
vi.mock('resend', () => ({
  Resend: class {
    emails = { send };
  },
}));
vi.mock('../config/env.js', () => ({
  env: {
    EMAIL_PROVIDER: 'resend',
    RESEND_API_KEY: 're_synthetic',
    EMAIL_FROM: 'test@example.test',
    FRONTEND_URL: 'https://example.test',
  },
}));
const invoke = () =>
  EmailService.expiry(
    'target@example.test',
    '<User>',
    'Policy 1234 5678 9012',
    'ABCDE1234F',
    '2030-04-10',
    7,
    'unique-test',
  );
it('escapes expiry content, masks identifiers and supplies an idempotency key', async () => {
  send.mockResolvedValueOnce({ data: { id: 'accepted' } });
  await invoke();
  const [mail, options] = send.mock.calls[0];
  expect(options.idempotencyKey).toBe('unique-test');
  expect(mail.html).toContain('&lt;User&gt;');
  expect(mail.html).toContain('2030-04-10');
  expect(mail.html).not.toMatch(/ABCDE1234F|5678/);
});
it('does not count rejection or an absent provider receipt as acceptance', async () => {
  for (const response of [{ error: { message: 'denied' } }, { data: {} }]) {
    send.mockResolvedValueOnce(response);
    await expect(invoke()).rejects.toThrow('Email rejected');
  }
});
