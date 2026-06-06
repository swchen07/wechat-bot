import http from 'http'
import path from 'path'
import { mkdir } from 'fs/promises'
import puppeteer from 'puppeteer'
import { FileBox } from 'file-box'
import { getWechatRuntimeConfig } from '../../config/env.js'
import { recordWechatStatus, getLoginState } from './statusStore.js'
import { resolveWechatRoom } from './roomDirectory.js'

let pdfBrowser = null

// Message sending lock - prevent concurrent sends causing 400 errors
let messageLock = null
let lastDisconnectTime = 0
const DISCONNECT_COOLDOWN_MS = 10000 // 10 second cooldown after disconnect

export function recordDisconnect() {
  lastDisconnectTime = Date.now()
}

async function withMessageLock(fn) {
  while (messageLock !== null) {
    await messageLock.catch(() => {})
  }
  let release
  messageLock = new Promise((resolve) => { release = resolve })
  try {
    return await fn()
  } finally {
    messageLock = null
    release()
  }
}

function isBotLoggedIn(bot) {
  // Check both wechaty bot state and our status store state
  try {
    const wechatyState = bot.loggedIn !== false && bot.isLoggedIn !== false
    const storedState = getLoginState() === 'logged_in'
    return wechatyState && storedState
  } catch {
    return false
  }
}

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' })
  response.end(JSON.stringify(payload))
}

function readJsonBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = []
    request.on('data', (chunk) => chunks.push(chunk))
    request.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8')
        resolve(text ? JSON.parse(text) : {})
      } catch (error) {
        reject(error)
      }
    })
    request.on('error', reject)
  })
}

function verifyToken(request, token) {
  if (!token) return true
  const authorization = request.headers.authorization || ''
  return authorization === `Bearer ${token}`
}

async function sayLongText(target, text, maxMessageSize) {
  let rest = String(text || '')
  while (rest.length > maxMessageSize) {
    await target.say(rest.slice(0, maxMessageSize))
    rest = rest.slice(maxMessageSize)
  }
  if (rest) {
    await target.say(rest)
  }
}

function escapeHtml(value) {
  return String(value || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function safeFilename(value, fallback = 'wechat-message') {
  const cleaned = String(value || '')
    .replace(/[\\/:*?"<>|\s]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80)
  return cleaned || fallback
}

function formatTimestampForFilename(date) {
  const pad = (value) => String(value).padStart(2, '0')
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    '_',
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
  ].join('')
}

function messageTitle(message, index) {
  const firstLine = String(message || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean)
  return firstLine || `微信推送消息 ${index + 1}`
}

function messageSectionHtml(message, index) {
  const title = messageTitle(message, index)
  return `
  <section>
    <h2>${escapeHtml(title)}</h2>
    <pre>${escapeHtml(message)}</pre>
  </section>`
}

async function getPdfBrowser() {
  if (!pdfBrowser) {
    pdfBrowser = await puppeteer.launch({
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    })
  }
  return pdfBrowser
}

async function renderMessagesPdf(messages, config) {
  const title = messageTitle(messages[0], 0)
  const now = new Date()
  const timestamp = formatTimestampForFilename(now)
  const outDir = path.resolve(process.cwd(), config.pushPdfDir)
  await mkdir(outDir, { recursive: true })
  const pdfPath = path.join(outDir, `投标信息_${timestamp}.pdf`)
  const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body {
      margin: 0;
      padding: 40px;
      color: #1f2933;
      font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif;
      font-size: 14px;
      line-height: 1.65;
    }
    h1 {
      margin: 0 0 18px;
      font-size: 20px;
      line-height: 1.35;
      font-weight: 700;
    }
    .meta {
      margin-bottom: 24px;
      color: #667085;
      font-size: 12px;
    }
    section {
      break-inside: avoid;
      margin: 0 0 26px;
      padding: 0 0 20px;
      border-bottom: 1px solid #e5e7eb;
    }
    section:last-child {
      border-bottom: 0;
    }
    h2 {
      margin: 0 0 12px;
      font-size: 16px;
      line-height: 1.4;
      font-weight: 700;
    }
    pre {
      margin: 0;
      white-space: pre-wrap;
      word-break: break-word;
      font-family: inherit;
    }
  </style>
</head>
<body>
  <h1>${escapeHtml(title)}</h1>
  <div class="meta">Generated at ${escapeHtml(now.toLocaleString('zh-CN', { hour12: false }))} · ${messages.length} 条消息</div>
  ${messages.map((message, index) => messageSectionHtml(message, index)).join('\n')}
</body>
</html>`
  const browser = await getPdfBrowser()
  const page = await browser.newPage()
  try {
    await page.setContent(html, { waitUntil: 'networkidle0' })
    await page.pdf({
      path: pdfPath,
      format: 'A4',
      printBackground: true,
      margin: { top: '18mm', right: '16mm', bottom: '18mm', left: '16mm' },
    })
  } finally {
    await page.close()
  }
  return pdfPath
}

async function sayMessagesPdf(target, messages, config) {
  const pdfPath = await renderMessagesPdf(messages, config)
  const file = FileBox.fromFile(pdfPath)
  await target.say(file)
}

async function sendRoomMessage(bot, roomName, messages, options = {}) {
  return withMessageLock(async () => {
    // Check login status
    if (!isBotLoggedIn(bot)) {
      throw new Error('Bot is not logged in, skipping message send')
    }

    // Cooldown check after disconnect
    const now = Date.now()
    if (now - lastDisconnectTime < DISCONNECT_COOLDOWN_MS) {
      throw new Error(`Bot recently disconnected, waiting ${DISCONNECT_COOLDOWN_MS / 1000}s before sending`)
    }

    const config = getWechatRuntimeConfig()
    if (!config.roomWhiteList.includes(roomName)) {
      throw new Error(`Room is not in ROOM_WHITELIST: ${roomName}`)
    }
    const { room, source } = await resolveWechatRoom(bot, roomName, config.dataDir)
    if (!room) {
      throw new Error(`Room is not available in the current WeChat session: ${roomName}. Send any message in the room after bot login, then retry.`)
    }
    if (source === 'saved-id') {
      console.log(`Using saved WeChat room ID for push: ${roomName}`)
    }
    const asPdf = options.asPdf ?? config.pushPdfEnabled
    const sendText = !asPdf || config.pushPdfSendText || options.sendText === true
    for (const message of messages) {
      if (sendText) {
        await sayLongText(room, message, config.pushMaxMessageSize)
      }
    }
    if (asPdf) {
      await sayMessagesPdf(room, messages, config)
    }
  })
}

export function startWechatPushServer(bot) {
  const config = getWechatRuntimeConfig()
  const port = config.pushPort
  const host = config.pushHost
  const token = process.env.WECHAT_PUSH_TOKEN || ''

  const server = http.createServer(async (request, response) => {
    if (request.method === 'GET' && request.url === '/health') {
      sendJson(response, 200, {
        ok: true,
        ready: isBotLoggedIn(bot),
        loginState: getLoginState(),
      })
      return
    }

    if (request.method !== 'POST' || request.url !== '/send') {
      sendJson(response, 404, { ok: false, error: 'Not found' })
      return
    }

    if (!verifyToken(request, token)) {
      sendJson(response, 401, { ok: false, error: 'Unauthorized' })
      return
    }

    try {
      const body = await readJsonBody(request)
      const room = String(body.room || '').trim()
      const messages = Array.isArray(body.messages)
        ? body.messages.map((message) => String(message || '').trim()).filter(Boolean)
        : [String(body.text || '').trim()].filter(Boolean)
      if (!room || !messages.length) {
        sendJson(response, 400, { ok: false, error: 'room and text/messages are required' })
        return
      }

      await sendRoomMessage(bot, room, messages, {
        asPdf: body.asPdf ?? body.as_pdf,
        sendText: body.sendText ?? body.send_text,
      })
      await recordWechatStatus(config.dataDir, 'push_success', {
        room,
        messageCount: messages.length,
      })
      sendJson(response, 200, { ok: true, sent: messages.length })
    } catch (error) {
      console.error('wechat push failed:', error)
      await recordWechatStatus(config.dataDir, 'push_failure', {
        message: error.message || String(error),
      })
      sendJson(response, 500, { ok: false, error: error.message || String(error) })
    }
  })

  server.listen(port, host, () => {
    console.log(`WeChat push server listening at http://${host}:${port}`)
    recordWechatStatus(config.dataDir, 'push_server_start', { host, port }).catch((error) => {
      console.error('failed to write wechat status:', error)
    })
  })

  return server
}
