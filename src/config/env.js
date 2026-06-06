import dotenv from 'dotenv'

const dotenvResult = dotenv.config()

export const env = {
  ...(dotenvResult.parsed || {}),
  ...process.env,
}

export function readCsvEnv(key) {
  return (env[key] || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
}

export function getWechatRuntimeConfig() {
  return {
    botName: env.BOT_NAME || '',
    autoReplyPrefix: env.AUTO_REPLY_PREFIX || '',
    aliasWhiteList: readCsvEnv('ALIAS_WHITELIST'),
    roomWhiteList: readCsvEnv('ROOM_WHITELIST'),
    dataDir: env.WECHAT_DATA_DIR || '.data/wechat',
    wechatMemDir: env.WECHAT_MEM_DIR || '../../output/wechat_mem',
    storeMessages: env.WECHAT_STORE_MESSAGES !== 'false',
    commandPrefix: env.BOT_COMMAND_PREFIX || '/',
    enableRemoteOpenCli: env.ENABLE_REMOTE_OPENCLI === 'true',
    pushEnabled: env.WECHAT_PUSH_ENABLED === 'true' || env.WECHAT_PUSH_ENABLED === '1',
    pushHost: env.WECHAT_PUSH_HOST || '127.0.0.1',
    pushPort: Number(env.WECHAT_PUSH_PORT || 3001),
    pushMaxMessageSize: Number(env.WECHAT_PUSH_MAX_MESSAGE_SIZE || 2000),
    pushPdfEnabled: env.WECHAT_PUSH_PDF_ENABLED === 'true' || env.WECHAT_PUSH_PDF_ENABLED === '1',
    pushPdfSendText: env.WECHAT_PUSH_PDF_SEND_TEXT === 'true' || env.WECHAT_PUSH_PDF_SEND_TEXT === '1',
    pushPdfDir: env.WECHAT_PUSH_PDF_DIR || '.data/push-pdfs',
    timezone: env.WECHAT_TIMEZONE || 'Asia/Shanghai',
    randomReplyRate: parseFloat(env.RANDOM_REPLY_RATE) || 0,
  }
}

export function getLarkRuntimeConfig() {
  return {
    bin: env.LARK_CLI_BIN || 'lark-cli',
    defaultIdentity: env.LARK_DEFAULT_IDENTITY || 'user',
  }
}

export function getOpenCliRuntimeConfig() {
  return {
    bin: env.OPENCLI_BIN || '',
    npmPackage: env.OPENCLI_NPM_PACKAGE || '@jackwener/opencli',
  }
}

export function getPiRuntimeConfig() {
  return {
    bin: env.PI_BIN || '',
    npmPackage: env.PI_NPM_PACKAGE || '@earendil-works/pi-coding-agent',
    agentArgs: env.PI_AGENT_ARGS || '--print --no-session',
  }
}

export function getHermesRuntimeConfig() {
  return {
    bin: env.HERMES_BIN || 'hermes',
    agentArgs:
      env.HERMES_AGENT_ARGS ||
      'chat -Q --source tool --max-turns 3 -t file,web,skills,memory,todo,clarify -q',
  }
}

export function getOpenclawRuntimeConfig() {
  return {
    bin: env.OPENCLAW_BIN || 'openclaw',
    agentArgs: env.OPENCLAW_AGENT_ARGS || 'agent --agent wechat-bot-0 --local',
  }
}
