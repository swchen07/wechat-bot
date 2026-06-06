import { getHermesRuntimeConfig } from '../config/env.js'
import { resolveAgentRoute } from '../config/agentRouting.js'
import { splitCommand, runCommand, streamCommand } from '../utils/process.js'

export function resolveHermesCommand() {
  const config = getHermesRuntimeConfig()
  const configured = splitCommand(config.bin)
  if (configured.length) {
    return {
      command: configured[0],
      args: configured.slice(1),
    }
  }

  return {
    command: 'hermes',
    args: [],
  }
}

export async function runHermes(args = []) {
  const base = resolveHermesCommand()
  return streamCommand(base.command, [...base.args, ...args])
}

/**
 * 调用 Hermes agent 处理用户消息
 *
 * @param {string} prompt - 用户消息（含 ---USER_MESSAGE--- 结构）
 * @param {object} context - { roomName?, alias?, channel }
 * @param {object} options - { cwd?, timeout? }
 */
export async function askHermes(prompt, context = {}, options = {}) {
  const base = resolveHermesCommand()
  const config = getHermesRuntimeConfig()
  const projectDir = '/Users/swchen/LocalCodes/97_Life/BidSpider'

  // 从 agent-routing.yaml 解析动态路由
  const route = resolveAgentRoute(context, 'hermes')
  const skill = route.skill || 'bid-spider-agent'
  const tools = route.tools || 'file,web,skills,memory,todo,clarify'
  const maxTurns = route.max_turns ?? 3
  const timeout = (route.timeout || 90) * 1000

  // 构建 agent 参数
  // 注意：-s 必须在 -q 之前，否则 -q 会吞掉后面的参数
  const agentArgs = [
    'chat',
    '-Q',
    '--source', 'tool',
    '--max-turns', String(maxTurns),
    '-t', tools,
    '-s', skill,
    '-q',
  ]

  if (context.roomName) {
    console.log(`[hermes] routing room="${context.roomName}" → skill=${skill} tools=${tools} max_turns=${maxTurns} timeout=${timeout/1000}s`)
  } else if (context.alias) {
    console.log(`[hermes] routing user="${context.alias}" → skill=${skill} tools=${tools} max_turns=${maxTurns} timeout=${timeout/1000}s`)
  }

  const result = await runCommand(
    base.command,
    [...base.args, ...agentArgs, prompt],
    { cwd: options.cwd || projectDir, timeout: options.timeout || timeout },
  )

  if (result.code !== 0 || result.killed) {
    const reason = result.killed ? `timed out after ${timeout/1000}s` : ''
    const detail = result.stderr || result.stdout || `exit code ${result.code}`
    throw new Error(`hermes failed (${reason}): ${detail}`)
  }

  const response = result.stdout.trim()
  if (!response) {
    const stderrSnippet = result.stderr ? ` (stderr: ${result.stderr.slice(-200)})` : ''
    throw new Error(`hermes returned an empty response${stderrSnippet}`)
  }

  return response
}
