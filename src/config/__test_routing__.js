/**
 * 测试 agent-routing.yaml 和动态路由逻辑
 *
 * 运行: node src/config/__test_routing__.js
 *
 * 注意：此测试不实际调用 openclaw/hermes，只验证：
 *   1. YAML 加载和解析
 *   2. 路由匹配逻辑（default / user / room 优先级）
 *   3. 适配器参数构建（检查拼接结果）
 */

import { resolveAgentRoute, resolveBackend, reloadRoutingConfig } from './agentRouting.js'

let passed = 0
let failed = 0

function assert(condition, label) {
  if (condition) {
    passed++
    console.log(`  ✓ ${label}`)
  } else {
    failed++
    console.error(`  ✗ ${label}`)
  }
}

// ── Test 1: YAML 加载 ────────────────────────────────────────
console.log('\n── Test 1: YAML 加载 ──')

reloadRoutingConfig()
const route1 = resolveAgentRoute({}, 'openclaw')
assert(route1.agent === 'wechat-bot-0', 'default openclaw agent = wechat-bot-0')
assert(route1.timeout === 600, 'default openclaw timeout = 600')

const route2 = resolveAgentRoute({}, 'hermes')
assert(route2.skill === 'bid-spider-agent', 'default hermes skill = bid-spider-agent')
assert(route2.tools === 'file,web,skills,memory,todo,clarify', 'default hermes tools')
assert(route2.max_turns === 3, 'default hermes max_turns = 3')
assert(route2.timeout === 90, 'default hermes timeout = 90')

// ── Test 2: 路由匹配优先级 ───────────────────────────────────
console.log('\n── Test 2: 路由匹配优先级 ──')

// 群聊场景：群和个人都配了 → 群优先
const roomCtx = { roomName: 'XX项目群', alias: '张三', channel: 'group' }
const routeRoom = resolveAgentRoute(roomCtx, 'openclaw')
// 当前 YAML 中 rooms 和 users 都是注释掉的，所以应该都 fallback 到 default
assert(routeRoom.agent === 'wechat-bot-0', 'room fallback to default')

// 私聊场景
const privateCtx = { alias: '张三', channel: 'private' }
const routePrivate = resolveAgentRoute(privateCtx, 'openclaw')
assert(routePrivate.agent === 'wechat-bot-0', 'private fallback to default')

// 不认识的用户 → default
const unknownCtx = { alias: '不认识的人', channel: 'private' }
const routeUnknown = resolveAgentRoute(unknownCtx, 'hermes')
assert(routeUnknown.skill === 'bid-spider-agent', 'unknown user → default skill')

// ── Test 3: 保持 .env 兼容性 ─────────────────────────────────
console.log('\n── Test 3: 保持 .env 兼容性 ──')

// 不带 context 调用 → 应该拿到 default 配置
const noCtx = resolveAgentRoute({}, 'openclaw')
assert(noCtx.agent === 'wechat-bot-0', 'empty context → default agent')
assert(noCtx.timeout === 600, 'empty context → default timeout')

// ── Test 4: 模拟动态参数拼接 ────────────────────────────────
console.log('\n── Test 4: 模拟动态参数拼接 ──')

function buildOpenclawArgs(context) {
  const route = resolveAgentRoute(context, 'openclaw')
  const agentId = route.agent || 'wechat-bot-0'
  const sessionKey = route.session || null
  const args = ['agent', '--agent', agentId]
  if (sessionKey) {
    args.push('--session-key', sessionKey)
  }
  args.push('--local', '--message', 'TEST_PROMPT')
  return args
}

function buildHermesArgs(context) {
  const route = resolveAgentRoute(context, 'hermes')
  const skill = route.skill || 'bid-spider-agent'
  const tools = route.tools || 'file,web,skills,memory,todo,clarify'
  const maxTurns = route.max_turns ?? 3
  return ['chat', '-Q', '--source', 'tool', '--max-turns', String(maxTurns), '-t', tools, '-s', skill, '-q', 'TEST_PROMPT']
}

{
  const args = buildOpenclawArgs({ alias: '测试人' })
  // default session=main → args: ['agent', '--agent', 'wechat-bot-0', '--session-key', 'main', '--local', '--message', 'TEST_PROMPT']
  assert(args[2] === 'wechat-bot-0', 'openclaw default args: agent ID')
  assert(args[3] === '--session-key', 'openclaw default args: --session-key')
  assert(args[4] === 'main', 'openclaw default args: session=main')
  assert(args[5] === '--local', 'openclaw default args: --local')
}

// ── Test 5: 用户路由带独立 session ─────────────────────────────────
console.log('\n── Test 5: 用户路由带独立 session ──')

{
  // 啊嘞 → agent=main, session=main（来自 YAML）
  const args = buildOpenclawArgs({ alias: '啊嘞' })
  assert(args[2] === 'main', '用户啊嘞: agent=main')
  assert(args[4] === 'main', '用户啊嘞: session=main')
  assert(args.includes('--session-key'), '用户啊嘞: has --session-key')
}

{
  // 未知用户 → 应该用 default 的 session=main
  const args = buildOpenclawArgs({ alias: '陌生人' })
  assert(args[4] === 'main', '陌生人 fallback: session=main')
}

{
  const args = buildHermesArgs({ alias: '测试人' })
  assert(args[9] === 'bid-spider-agent', 'hermes default args: -s before -q')
  assert(args[11] === 'TEST_PROMPT', 'hermes default args: prompt at end')
  // 验证 -s 在 -q 前面
  const sIdx = args.indexOf('-s')
  const qIdx = args.indexOf('-q')
  assert(sIdx < qIdx, `hermes arg order: -s(idx=${sIdx}) before -q(idx=${qIdx})`)
}

// ── Test 6: resolveBackend 动态后端选择 ──────────────────────
console.log('\n── Test 6: resolveBackend 动态后端选择 ──')

// 空 context → default.backend = 'openclaw'
{
  const b = resolveBackend({}, 'hermes')
  assert(b === 'openclaw', 'empty context → default.backend=openclaw (overrides CLI hermes)')
}

// 未知用户 → default.backend
{
  const b = resolveBackend({ alias: '陌生人' }, 'hermes')
  assert(b === 'openclaw', 'unknown user → default.backend=openclaw')
}

// 已知用户啊嘞 → users.啊嘞.backend = 'openclaw'
{
  const b = resolveBackend({ alias: '啊嘞' }, 'hermes')
  assert(b === 'openclaw', '用户啊嘞 → backend=openclaw')
}

// 群聊优先 → rooms."多多说不要不要".backend = 'openclaw'
{
  const b = resolveBackend({ roomName: '多多说不要不要' }, 'hermes')
  assert(b === 'openclaw', '群多多说不要不要 → backend=openclaw')
}

// 群和用户都有 backend → 群优先
{
  const b = resolveBackend({ roomName: '多多说不要不要', alias: '啊嘞' }, 'hermes')
  assert(b === 'openclaw', '群+用户冲突 → 群优先')
}

// 无 default.backend 时 fallback 到 CLI 的 ServiceType
// 需要在测试中模拟（当前 YAML 有 default.backend，所以用不存在 key 的场景验证逻辑）
{
  // resolveBackend 的 fallback 链是写死的，不需要 mock —— 第四个参数就是 CLI 的 ServiceType
  const b = resolveBackend({ alias: '不存在的用户' }, 'openclaw')
  assert(b === 'openclaw', '无匹配 → CLI defaultBackend=openclaw')
}

// ── 汇总 ─────────────────────────────────────────────────────
console.log(`\n${'='.repeat(40)}`)
console.log(`Results: ${passed} passed, ${failed} failed`)
if (failed > 0) {
  process.exitCode = 1
}
