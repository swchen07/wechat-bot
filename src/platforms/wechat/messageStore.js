import fs from 'fs'
import path from 'path'
import { getWechatRuntimeConfig } from '../../config/env.js'

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true })
}

function dateFolder() {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function safeName(name) {
  return (name || 'unknown').replace(/[\\/:*?"<>|]/g, '_').trim()
}

export function getMemBaseDir() {
  const config = getWechatRuntimeConfig()
  return path.resolve(process.cwd(), config.wechatMemDir || 'output/wechat_mem')
}

function conversationPath({ roomName, alias }) {
  const base = getMemBaseDir()
  const contact = roomName || alias || 'unknown'
  return path.join(base, safeName(contact), dateFolder())
}

export function getMessageStorePath(options = {}) {
  return path.join(conversationPath(options), 'messages.jsonl')
}

function filesPath(options = {}) {
  return path.join(conversationPath(options), 'files')
}

// ── capture incoming (also exported as captureWechatMessage for bot.js compat)
export async function captureIncomingMessage(message, bot, options = {}) {
  const storeMessages = options.storeMessages !== false
  if (!storeMessages) return null

  const talker = message.talker()
  const room = message.room()
  const isText = message.type() === bot.Message.Type.Text
  const roomName = room ? await room.topic() : ''
  const remarkName = talker ? await talker.alias() : ''
  const talkerName = talker ? await talker.name() : ''
  const alias = remarkName || talkerName

  const record = {
    time: new Date().toISOString(),
    from: 'user',
    contact: { roomName, alias },
    text: isText ? message.text() : '[非文本消息]',
  }

  const opts = { roomName, alias }
  const p = getMessageStorePath(opts)
  ensureDir(path.dirname(p))
  ensureDir(filesPath(opts))
  fs.appendFileSync(p, JSON.stringify(record) + '\n', 'utf8')

  return record
}

// ── capture bot reply (called from sendMessage.js) ────────────
export async function captureBotReply(replyText, contactOpts = {}) {
  const record = {
    time: new Date().toISOString(),
    from: 'bot',
    contact: { roomName: contactOpts.roomName || '', alias: contactOpts.alias || '' },
    text: replyText || '',
  }

  const opts = { roomName: contactOpts.roomName, alias: contactOpts.alias }
  const p = getMessageStorePath(opts)
  ensureDir(path.dirname(p))
  ensureDir(filesPath(opts))
  fs.appendFileSync(p, JSON.stringify(record) + '\n', 'utf8')

  return record
}

// ── scanner (used by analyzer) ────────────────────────────────
export function loadWechatMessages(options = {}) {
  const base = getMemBaseDir()
  if (!fs.existsSync(base)) return []

  const all = []
  // new structure: base/群名/日期/messages.jsonl
  const contactDirs = fs.readdirSync(base).filter((name) => {
    const full = path.join(base, name)
    return fs.statSync(full).isDirectory() && name !== 'files'
  })

  for (const cd of contactDirs.sort()) {
    const cp = path.join(base, cd)
    const dateDirs = fs.readdirSync(cp).filter((name) => {
      const full = path.join(cp, name)
      return fs.statSync(full).isDirectory() && /^\d{4}-\d{2}-\d{2}$/.test(name)
    })

    for (const dd of dateDirs.sort()) {
      const jl = path.join(cp, dd, 'messages.jsonl')
      if (!fs.existsSync(jl)) continue

      const lines = fs.readFileSync(jl, 'utf8').split('\n').filter(Boolean)
      for (const line of lines) {
        try {
          all.push(JSON.parse(line))
        } catch {
          /* skip */
        }
      }
    }
  }

  all.sort((a, b) => (a.time || '').localeCompare(b.time || ''))

  const limit = Number(options.limit || 0)
  return limit > 0 ? all.slice(-limit) : all
}

export function filterWechatMessages(records, filters = {}) {
  const startTime = filters.start ? new Date(filters.start).getTime() : null
  const endTime = filters.end ? new Date(filters.end).getTime() : null
  const query = filters.query ? filters.query.toLowerCase() : ''

  return records.filter((r) => {
    const c = r.contact || {}
    if (filters.room && c.roomName !== filters.room) return false
    if (filters.friend && c.alias !== filters.friend) return false
    if (query && !String(r.text || '').toLowerCase().includes(query)) return false
    if (startTime && new Date(r.time).getTime() < startTime) return false
    if (endTime && new Date(r.time).getTime() > endTime) return false
    return true
  })
}

// backward-compat alias for bot.js
export { captureIncomingMessage as captureWechatMessage }
