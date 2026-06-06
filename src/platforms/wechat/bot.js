import { WechatyBuilder, ScanStatus, log } from 'wechaty'
import qrTerminal from 'qrcode-terminal'
import { defaultMessage } from '../../wechaty/sendMessage.js'
import { captureWechatMessage } from './messageStore.js'
import { getWechatRuntimeConfig } from '../../config/env.js'
import { startWechatPushServer } from './pushServer.js'
import { recordWechatStatus } from './statusStore.js'
import { recordDisconnect } from './pushServer.js'
import { rememberWechatRoom } from './roomDirectory.js'

function onScan(qrcode, status) {
  if (status === ScanStatus.Waiting || status === ScanStatus.Timeout) {
    qrTerminal.generate(qrcode, { small: true })
    const qrcodeImageUrl = ['https://api.qrserver.com/v1/create-qr-code/?data=', encodeURIComponent(qrcode)].join('')
    console.log('onScan:', qrcodeImageUrl, ScanStatus[status], status)
  } else {
    log.info('onScan: %s(%s)', ScanStatus[status], status)
  }
}

function onLogin(user, config) {
  console.log(`${user} has logged in`)
  const date = new Date()
  console.log(`Current time:${date}`)
  console.log('Automatic robot chat mode has been activated')
  recordWechatStatus(config.dataDir, 'login', { user: String(user) }).catch((error) => {
    console.error('failed to write wechat status:', error)
  })
}

function onLogout(user, config) {
  console.log(`${user} has logged out`)
  recordDisconnect()
  recordWechatStatus(config.dataDir, 'logout', { user: String(user) }).catch((error) => {
    console.error('failed to write wechat status:', error)
  })
}

async function onFriendShip(friendship) {
  const friendShipRe = /chatgpt|chat/
  if (friendship.type() === 2 && friendShipRe.test(friendship.hello())) {
    await friendship.accept()
  }
}

export function createWechatBot(options = {}) {
  const config = getWechatRuntimeConfig()
  const chromeBin = process.env.CHROME_BIN ? { endpoint: process.env.CHROME_BIN } : {}
  const serviceType = options.serviceType || ''

  const bot = WechatyBuilder.build({
    name: 'WechatEveryDay',
    puppet: 'wechaty-puppet-wechat4u',
    puppetOptions: {
      uos: true,
      ...chromeBin,
    },
  })

  bot.on('scan', onScan)
  bot.on('login', (user) => onLogin(user, config))
  bot.on('logout', (user) => onLogout(user, config))
  bot.on('friendship', onFriendShip)
  bot.on('message', async (message) => {
    const room = message.room()
    if (room) {
      await rememberWechatRoom(room, config.dataDir).catch((error) => {
        console.error('failed to remember WeChat room:', error)
      })
    }
    await captureWechatMessage(message, bot, {
      dataDir: config.dataDir,
      storeMessages: config.storeMessages,
    })
    await defaultMessage(message, bot, serviceType)
  })
  bot.on('error', (error) => {
    console.error('bot error handle: ', error)
    recordWechatStatus(config.dataDir, 'error', {
      message: error.message || String(error),
      stack: error.stack || '',
    }).catch((statusError) => {
      console.error('failed to write wechat status:', statusError)
    })
  })

  return bot
}

export function startWechatBot(options = {}) {
  const bot = createWechatBot(options)
  const config = getWechatRuntimeConfig()
  recordWechatStatus(config.dataDir, 'start', {
    serviceType: options.serviceType || '',
  }).catch((error) => {
    console.error('failed to write wechat status:', error)
  })
  if (config.pushEnabled) {
    startWechatPushServer(bot)
  }
  bot
    .start()
    .then(() => console.log('Start to log in wechat...'))
    .catch((error) => console.error('botStart error: ', error))

  return bot
}
