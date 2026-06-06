import { getOpenclawRuntimeConfig } from '../config/env.js'
import { resolveAgentRoute } from '../config/agentRouting.js'
import { splitCommand, runCommand, streamCommand } from '../utils/process.js'

// Per-session mutex: serialize concurrent calls to the same OpenClaw session
// Key: "agentId:sessionKey", Value: Promise chain tail
const sessionQueues = new Map()

function enqueueSession(key, task) {
  const prev = sessionQueues.get(key) || Promise.resolve()
  const next = prev.then(task, task) // also run task if prev rejected, to avoid deadlock
  // Clean up after completion (both success and failure)
  const cleanup = next.then(
    () => { if (sessionQueues.get(key) === cleanup) sessionQueues.delete(key) },
    () => { if (sessionQueues.get(key) === cleanup) sessionQueues.delete(key) },
  )
  sessionQueues.set(key, cleanup)
  return next
}

export function resolveOpenclawCommand() {
  const config = getOpenclawRuntimeConfig()
  const configured = splitCommand(config.bin)
  if (configured.length) {
    return {
      command: configured[0],
      args: configured.slice(1),
    }
  }

  return {
    command: 'openclaw',
    args: [],
  }
}

export async function runOpenclaw(args = []) {
  const base = resolveOpenclawCommand()
  return streamCommand(base.command, [...base.args, ...args])
}

/**
 * 调用 OpenClaw agent 处理用户消息
 *
 * @param {string} prompt - 用户消息（含 ---USER_MESSAGE--- 结构）
 * @param {object} context - { roomName?, alias?, channel }
 * @param {object} options - { cwd?, timeout? }
 */
export async function askOpenclaw(prompt, context = {}, options = {}) {
  const base = resolveOpenclawCommand()
  const config = getOpenclawRuntimeConfig()
  const projectDir = '/Users/swchen/LocalCodes/97_Life/BidSpider'

  // 从 agent-routing.yaml 解析动态路由
  const route = resolveAgentRoute(context, 'openclaw')
  const agentId = route.agent || (config.defaultAgent) || 'wechat-bot-0'
  const timeout = (route.timeout || config.defaultTimeout || 300) * 1000
  const sessionKey = route.session || config.defaultSession || null

  const args = ['agent', '--agent', agentId]
  if (sessionKey) {
    args.push('--session-key', sessionKey)
  }
  args.push('--local', '--message', prompt)

  const ctxLabel = context.roomName ? `room="${context.roomName}"` : `user="${context.alias || 'unknown'}"`
  const queueKey = `${agentId}:${sessionKey || '__default__'}`
  console.log(`[openclaw] routing ${ctxLabel} → agent=${agentId} session=${sessionKey || '(default)'} timeout=${timeout/1000}s queueKey=${queueKey}`)

  const result = await enqueueSession(queueKey, () => runCommand(
    base.command,
    [...base.args, ...args],
    { cwd: options.cwd || projectDir, timeout: options.timeout || timeout },
  ))

  if (result.code !== 0 || result.killed) {
    const reason = result.killed ? `timed out after ${timeout/1000}s` : ''
    const detail = result.stderr || result.stdout || `exit code ${result.code}`
    throw new Error(`openclaw failed (${reason}): ${detail}`)
  }

  // Strip ANSI escape codes and OpenClaw internal log lines from stdout
  const cleanStdout = stripOpenclawDiagnostics(result.stdout)

  // openclaw agent --local writes JSON to stdout by default;
  // try parsing it, fall back to raw text
  let response = ''
  try {
    const parsed = JSON.parse(cleanStdout)
    const payloads = parsed.payloads || parsed.reply?.payloads || []
    if (payloads.length && payloads[0].text) {
      response = payloads[0].text
    } else if (parsed.text) {
      response = parsed.text
    } else if (parsed.reply) {
      response = typeof parsed.reply === 'string' ? parsed.reply : JSON.stringify(parsed.reply)
    } else {
      response = cleanStdout.trim()
    }
  } catch {
    response = cleanStdout.trim()
  }

  if (!response) {
    throw new Error(`openclaw returned an empty response${result.stderr ? `: ${result.stderr}` : ''}`)
  }

  return response
}

function stripOpenclawDiagnostics(raw) {
  // 1. Strip ANSI escape sequences
  let text = raw.replace(/\x1b\[[0-9;]*m/g, '')

  // 2. Remove lines that are OpenClaw internal diagnostics
  const diagPatterns = [
    /^\[agents\//,
    /^\[agent\//,
    /^\[tool-result-truncation\]/,
    /^tool policy /,
    /^\s*\[.*tool.*policy.*\]/i,
  ]
  const lines = text.split('\n').filter((line) => {
    const trimmed = line.trim()
    if (!trimmed) return false
    for (const p of diagPatterns) {
      if (p.test(trimmed)) return false
    }
    return true
  })

  return lines.join('\n')
}
