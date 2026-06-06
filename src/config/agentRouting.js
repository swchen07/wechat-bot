import yaml from 'js-yaml'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

// 缓存：只加载一次 YAML，后续调用直接读缓存
let _cache = null

function loadRoutingConfig() {
  if (_cache) return _cache

  // agent-routing.yaml 放在 src/wechat-bot/ 根目录
  const yamlPath = path.resolve(__dirname, '../../agent-routing.yaml')

  if (!fs.existsSync(yamlPath)) {
    console.log('[agentRouting] agent-routing.yaml not found, using empty config')
    _cache = { default: {}, rooms: {}, users: {} }
    return _cache
  }

  try {
    const raw = fs.readFileSync(yamlPath, 'utf8')
    _cache = yaml.load(raw) || { default: {}, rooms: {}, users: {} }
    console.log('[agentRouting] loaded config:', JSON.stringify(Object.keys(_cache.rooms || {}).length) + ' rooms, ' + JSON.stringify(Object.keys(_cache.users || {}).length) + ' users')
    return _cache
  } catch (err) {
    console.error('[agentRouting] failed to parse agent-routing.yaml:', err.message)
    _cache = { default: {}, rooms: {}, users: {} }
    return _cache
  }
}

/**
 * 根据当前对话上下文解析 agent 路由配置（后端参数）
 *
 * @param {object} context - { roomName?, alias?, channel: 'group'|'private' }
 * @param {string} backend - 'openclaw' | 'hermes'
 * @returns {object} 合并后的路由配置
 *
 * 匹配优先级：
 *   群聊 → rooms[roomName] > users[alias] > default
 *   私聊 → users[alias] > default
 */
export function resolveAgentRoute(context = {}, backend) {
  const config = loadRoutingConfig()
  const def = (config.default && config.default[backend]) || {}

  // 从 default 开始合并
  const route = { ...def }

  // 用户级覆盖
  if (context.alias) {
    const userConfig = config.users && config.users[context.alias] && config.users[context.alias][backend]
    if (userConfig) {
      Object.assign(route, userConfig)
    }
  }

  // 群聊级覆盖（优先级最高）
  if (context.roomName) {
    const roomConfig = config.rooms && config.rooms[context.roomName] && config.rooms[context.roomName][backend]
    if (roomConfig) {
      Object.assign(route, roomConfig)
    }
  }

  return route
}

/**
 * 根据当前对话上下文解析应该使用哪个后端
 *
 * @param {object} context - { roomName?, alias? }
 * @param {string} defaultBackend - CLI 启动时指定的 --agent 值（如 'openclaw'），作为最终 fallback
 * @returns {string} 'openclaw' | 'hermes' | 其他
 *
 * 匹配优先级：
 *   群聊 → rooms[roomName].backend > users[alias].backend > default.backend > defaultBackend
 *   私聊 → users[alias].backend > default.backend > defaultBackend
 */
export function resolveBackend(context = {}, defaultBackend) {
  const config = loadRoutingConfig()

  // 1. 群聊 room 的 backend（最高优先级）
  if (context.roomName) {
    const roomCfg = config.rooms && config.rooms[context.roomName]
    if (roomCfg && roomCfg.backend) return roomCfg.backend
  }

  // 2. 用户的 backend
  if (context.alias) {
    const userCfg = config.users && config.users[context.alias]
    if (userCfg && userCfg.backend) return userCfg.backend
  }

  // 3. default 的 backend
  if (config.default && config.default.backend) return config.default.backend

  // 4. CLI 传入的 --agent
  return defaultBackend
}

/**
 * 重新加载配置（用于调试或热更新）
 */
export function reloadRoutingConfig() {
  _cache = null
  return loadRoutingConfig()
}
