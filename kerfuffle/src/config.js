/** Reads and checks the environment once. Throws a plain sentence if the server must not start. */
export function loadConfig(env) {
  const production = env.NODE_ENV === 'production'
  const port = wholeNumber(env, 'PORT', 3000)
  if (production && !env.APP_URL) throw new Error('APP_URL is not set. Production needs the public address, such as https://kerfuffle.example.')

  let appUrl
  try {
    appUrl = new URL(env.APP_URL || `http://localhost:${port}`)
  } catch {
    throw new Error('APP_URL is not a valid address.')
  }
  if (appUrl.pathname !== '/' || appUrl.search) throw new Error('APP_URL must be a bare address with no path.')
  if (production && appUrl.protocol !== 'https:') throw new Error('APP_URL must start with https:// in production.')
  if (production && !(env.SMTP_URL && env.MAIL_FROM)) {
    throw new Error('SMTP_URL and MAIL_FROM are not set. Production needs them to email sign-in links.')
  }

  return {
    env,
    production,
    port,
    // Development prints sign-in links to the log, so it stays on this machine unless told otherwise.
    host: env.HOST || (production ? '0.0.0.0' : '127.0.0.1'),
    appUrl: appUrl.origin,
    dbPath: env.DB_PATH || 'data/app.db',
    trustProxy: wholeNumber(env, 'TRUST_PROXY', 0),
    dailyCaps: {
      sms: wholeNumber(env, 'SMS_DAILY_CAP', 100),
      voice: wholeNumber(env, 'VOICE_DAILY_CAP', 50),
      perAccount: wholeNumber(env, 'PAID_DAILY_CAP_PER_ACCOUNT', 20),
      email: wholeNumber(env, 'EMAIL_DAILY_CAP', 500),
    },
  }
}

function wholeNumber(env, name, fallback) {
  if (env[name] === undefined || env[name] === '') return fallback
  if (!/^\d+$/.test(env[name])) throw new Error(`${name} must be a whole number.`)
  return Number(env[name])
}
