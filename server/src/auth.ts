import { betterAuth } from 'better-auth'
import { bearer } from 'better-auth/plugins'
import type { BetterAuthOptions } from 'better-auth'
import type { Config } from './config'
import { createTransport } from 'nodemailer'

function smtpDelivery(config: Config) {
  const smtp = config.smtp
  if (!smtp) return undefined
  const url = new URL(smtp.url)
  const secure = url.protocol === 'smtps:'
  const transport = createTransport({
    host: url.hostname.replace(/^\[|\]$/g, ''),
    port: url.port ? Number(url.port) : secure ? 465 : 587,
    secure, requireTLS: config.production && !secure,
    auth: url.username ? { user: decodeURIComponent(url.username), pass: decodeURIComponent(url.password) } : undefined,
    connectionTimeout: 10_000, socketTimeout: 15_000,
  })
  return async (to: string, link: string) => {
    await transport.sendMail({ from: smtp.from, to, subject: 'Restablece tu contraseña de IraNotes', text: `Abre este enlace para cambiar tu contraseña de IraNotes. Caduca en 30 minutos. Si no pediste el cambio, ignora el mensaje.\n\n${link}` })
  }
}

export function createAuth(config: Config, database: BetterAuthOptions['database'], deliverReset = smtpDelivery(config)) {
  return betterAuth({
    appName: 'IraNotes',
    database,
    baseURL: config.authUrl,
    secret: config.authSecret,
    trustedOrigins: config.origins,
    plugins: [bearer()],
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
      requireEmailVerification: false,
      revokeSessionsOnPasswordReset: true,
      resetPasswordTokenExpiresIn: 30 * 60,
      sendResetPassword: deliverReset ? async ({ user, token }) => {
        const link = new URL(config.smtp?.resetOrigin ?? config.authUrl)
        link.hash = new URLSearchParams({ reset: token }).toString()
        // SMTP latency and failures must not reveal whether the account exists.
        void deliverReset(user.email, link.href).catch(() => console.warn('No se pudo enviar un correo de recuperación de IraNotes'))
      } : undefined,
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
    },
    rateLimit: {
      enabled: true,
      storage: 'database',
      window: 60,
      max: 60,
      customRules: {
        '/sign-in/email': { window: 60, max: 5 },
        '/sign-up/email': { window: 60, max: 5 },
        '/request-password-reset': { window: 60, max: 5 },
        '/reset-password': { window: 60, max: 5 },
      },
    },
    advanced: {
      useSecureCookies: config.production,
      // La API sobrescribe esta cabecera con la dirección del socket de Bun.
      ipAddress: { ipAddressHeaders: ['x-ntbk-client-ip'] },
    },
  })
}

export type Auth = ReturnType<typeof createAuth>
