import { Resend } from 'resend';
import { env } from '../config/env.js';

export function escapeMail(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export interface EmailDeliveryResult {
  delivered: boolean;
  messageId?: string;
  reason?: string;
}

export class EmailService {
  private static resendClient: Resend | null = null;

  public static isConfigured(): boolean {
    if (env.EMAIL_PROVIDER === 'resend' && /^re_\S+$/.test(env.RESEND_API_KEY?.trim() ?? '')) {
      return true;
    }
    return false;
  }

  private static getResend(): Resend | null {
    if (!this.resendClient && this.isConfigured() && env.RESEND_API_KEY) {
      this.resendClient = new Resend(env.RESEND_API_KEY);
    }
    return this.resendClient;
  }

  static async expiry(
    to: string,
    name: string,
    title: string,
    category: string,
    date: string,
    days: number,
    key: string,
  ) {
    const client = this.getResend();
    if (!client) throw new Error('Email unavailable');
    const safe = (str: string) =>
      escapeMail(str.replace(/\b[A-Z]{5}\d{4}[A-Z]\b|(?:\d[ -]?){4,}/gi, '[hidden]'));
    const result = await client.emails.send(
      {
        from: env.EMAIL_FROM,
        to: [to],
        subject: 'ApnaVault renewal reminder',
        html:
          '<div style="max-width:540px;margin:auto;font:16px/1.6 sans-serif;color:#0f172a"><h2>Renewal reminder</h2><p>Hello ' +
          safe(name) +
          ',</p><p>' +
          safe(title) +
          ' (' +
          safe(category) +
          ') expires ' +
          escapeMail(date) +
          ' - ' +
          days +
          ' days remaining.</p><p>Please renew and update your document.</p><a href="' +
          escapeMail(env.FRONTEND_URL) +
          '/reminders">Open ApnaVault</a></div>',
      },
      { idempotencyKey: key },
    );
    if (result.error || !result.data?.id) throw new Error('Email rejected');
  }

  private static maskEmail(email: string): string {
    const parts = email.split('@');
    if (parts.length !== 2) return '[REDACTED_EMAIL]';
    const [local, domain] = parts;
    const maskedLocal = local.length > 2 ? `${local[0]}***${local[local.length - 1]}` : '***';
    return `${maskedLocal}@${domain}`;
  }

  public static async sendVerificationEmail(
    to: string,
    name: string,
    rawToken: string,
  ): Promise<EmailDeliveryResult> {
    const masked = this.maskEmail(to);

    if (!this.isConfigured()) {
      if (env.NODE_ENV !== 'test') {
        console.warn(
          `[EmailService] Email provider unconfigured. Verification email delivery skipped for: ${masked}`,
        );
      }
      return {
        delivered: false,
        reason: 'EMAIL_PROVIDER_UNCONFIGURED',
      };
    }

    const verificationUrl = `${env.FRONTEND_URL}/verify-email?token=${rawToken}`;

    try {
      const resend = this.getResend();
      if (!resend) {
        return { delivered: false, reason: 'EMAIL_PROVIDER_UNAVAILABLE' };
      }

      const response = await resend.emails.send({
        from: env.EMAIL_FROM,
        to: [to],
        subject: 'Verify your ApnaVault Account',
        html: `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px;">
            <h2 style="color: #0f172a; margin-bottom: 8px;">Verify your ApnaVault Account</h2>
            <p style="color: #475569; font-size: 14px;">Namaste ${escapeMail(name)},</p>
            <p style="color: #475569; font-size: 14px; line-height: 1.5;">
              Thank you for setting up your family document vault. Please verify your email address by clicking the button below:
            </p>
            <div style="margin: 24px 0;">
              <a href="${verificationUrl}" style="background-color: #0f172a; color: #ffffff; padding: 12px 24px; text-decoration: none; border-radius: 8px; font-weight: 600; font-size: 14px; display: inline-block;">
                Verify Email Address
              </a>
            </div>
            <p style="color: #64748b; font-size: 12px;">This link will expire in ${env.VERIFICATION_TOKEN_EXPIRES_HOURS} hours. If you did not create an ApnaVault account, you can safely ignore this email.</p>
          </div>
        `,
      });

      if (response.error) {
        console.error(`[EmailService] Failed to deliver verification email to ${masked}:`);
        return { delivered: false, reason: 'EMAIL_REJECTED' };
      }

      console.log(
        `[EmailService] Verification email sent to ${masked}. Message ID: ${response.data?.id}`,
      );
      return { delivered: true, messageId: response.data?.id };
    } catch (error: unknown) {
      console.error(`[EmailService] Unexpected error sending verification email to ${masked}:`);
      return { delivered: false, reason: 'EMAIL_UNAVAILABLE' };
    }
  }

  public static async sendPasswordResetEmail(
    to: string,
    name: string,
    rawToken: string,
  ): Promise<EmailDeliveryResult> {
    const masked = this.maskEmail(to);

    if (!this.isConfigured()) {
      if (env.NODE_ENV !== 'test') {
        console.warn(
          `[EmailService] Email provider unconfigured. Password reset delivery skipped for: ${masked}`,
        );
      }
      return {
        delivered: false,
        reason: 'EMAIL_PROVIDER_UNCONFIGURED',
      };
    }

    const resetUrl = `${env.FRONTEND_URL}/reset-password?token=${rawToken}`;

    try {
      const resend = this.getResend();
      if (!resend) {
        return { delivered: false, reason: 'EMAIL_PROVIDER_UNAVAILABLE' };
      }

      const response = await resend.emails.send({
        from: env.EMAIL_FROM,
        to: [to],
        subject: 'Reset your ApnaVault Password',
        html: `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px;">
            <h2 style="color: #0f172a; margin-bottom: 8px;">Reset your ApnaVault Password</h2>
            <p style="color: #475569; font-size: 14px;">Namaste ${escapeMail(name)},</p>
            <p style="color: #475569; font-size: 14px; line-height: 1.5;">
              We received a request to reset the password for your ApnaVault account. Click the button below to choose a new password:
            </p>
            <div style="margin: 24px 0;">
              <a href="${resetUrl}" style="background-color: #0f172a; color: #ffffff; padding: 12px 24px; text-decoration: none; border-radius: 8px; font-weight: 600; font-size: 14px; display: inline-block;">
                Reset Password
              </a>
            </div>
            <p style="color: #64748b; font-size: 12px;">This single-use link expires in ${env.PASSWORD_RESET_TOKEN_EXPIRES_MINUTES} minutes. If you did not request a password reset, your account is safe and no action is needed.</p>
          </div>
        `,
      });

      if (response.error) {
        console.error(`[EmailService] Failed to deliver password reset to ${masked}:`);
        return { delivered: false, reason: 'EMAIL_REJECTED' };
      }

      console.log(
        `[EmailService] Password reset email sent to ${masked}. Message ID: ${response.data?.id}`,
      );
      return { delivered: true, messageId: response.data?.id };
    } catch (error: unknown) {
      console.error(`[EmailService] Unexpected error sending password reset email to ${masked}:`);
      return { delivered: false, reason: 'EMAIL_UNAVAILABLE' };
    }
  }
}
