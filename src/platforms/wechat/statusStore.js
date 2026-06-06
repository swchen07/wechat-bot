import path from 'path'
import { mkdir, readFile, writeFile } from 'fs/promises'

const STATUS_FILE = 'status.json'

// Module-level state for synchronous login checks
let currentLoginState = 'unknown'
let currentLoginUser = ''

function nowIso() {
  return new Date().toISOString()
}

function defaultStatus() {
  return {
    version: 1,
    startedAt: nowIso(),
    updatedAt: nowIso(),
    login: {
      state: 'starting',
      user: '',
      loggedInAt: '',
      loggedOutAt: '',
    },
    push: {
      total: 0,
      succeeded: 0,
      failed: 0,
      lastSuccessAt: '',
      lastFailureAt: '',
      lastError: '',
    },
    errors: [],
    events: [],
  }
}

export function getWechatStatusPath(dataDir = '.data/wechat') {
  return path.join(dataDir, STATUS_FILE)
}

async function readStatus(dataDir) {
  const statusPath = getWechatStatusPath(dataDir)
  try {
    const text = await readFile(statusPath, 'utf8')
    return { ...defaultStatus(), ...JSON.parse(text) }
  } catch {
    return defaultStatus()
  }
}

async function writeStatus(dataDir, status) {
  const statusPath = getWechatStatusPath(dataDir)
  await mkdir(path.dirname(statusPath), { recursive: true })
  await writeFile(statusPath, JSON.stringify(status, null, 2), 'utf8')
}

export async function recordWechatStatus(dataDir, type, payload = {}) {
  const status = await readStatus(dataDir)
  const at = nowIso()
  status.updatedAt = at

  if (type === 'start') {
    currentLoginState = 'starting'
    status.login = {
      ...status.login,
      state: 'starting',
    }
  } else if (type === 'push_server_start') {
    status.push = {
      ...status.push,
      host: String(payload.host || ''),
      port: Number(payload.port || 0),
    }
  } else if (type === 'login') {
    currentLoginState = 'logged_in'
    currentLoginUser = String(payload.user || '')
    status.login = {
      ...status.login,
      state: 'logged_in',
      user: currentLoginUser,
      loggedInAt: at,
    }
  } else if (type === 'logout') {
    currentLoginState = 'logged_out'
    status.login = {
      ...status.login,
      state: 'logged_out',
      user: String(payload.user || status.login.user || ''),
      loggedOutAt: at,
    }
  } else if (type === 'error') {
    if (currentLoginState === 'starting' || currentLoginState === 'unknown') {
      currentLoginState = 'error'
    }
    status.login = {
      ...status.login,
      state: status.login.state === 'starting' ? 'error' : status.login.state,
    }
    status.errors.push({
      at,
      message: String(payload.message || payload.error || ''),
      stack: String(payload.stack || ''),
    })
    status.errors = status.errors.slice(-100)
  } else if (type === 'push_success') {
    status.push.total += 1
    status.push.succeeded += 1
    status.push.lastSuccessAt = at
    status.push.lastError = ''
  } else if (type === 'push_failure') {
    status.push.total += 1
    status.push.failed += 1
    status.push.lastFailureAt = at
    status.push.lastError = String(payload.message || payload.error || '')
  }

  status.events.push({ at, type, ...payload })
  status.events = status.events.slice(-200)
  await writeStatus(dataDir, status)
}

// Synchronous login state getter for use in hot paths (message sending)
export function getLoginState() {
  return currentLoginState
}

export function getLoginUser() {
  return currentLoginUser
}
