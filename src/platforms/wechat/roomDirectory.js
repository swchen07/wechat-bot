import path from 'path'
import { mkdir, readFile, writeFile } from 'fs/promises'

const ROOM_DIRECTORY_FILE = 'rooms.json'
let writeQueue = Promise.resolve()

function emptyDirectory() {
  return {
    version: 1,
    rooms: {},
  }
}

export function getWechatRoomDirectoryPath(dataDir = '.data/wechat') {
  return path.join(dataDir, ROOM_DIRECTORY_FILE)
}

export async function readWechatRoomDirectory(dataDir = '.data/wechat') {
  try {
    const text = await readFile(getWechatRoomDirectoryPath(dataDir), 'utf8')
    const parsed = JSON.parse(text)
    return {
      version: 1,
      rooms: parsed.rooms && typeof parsed.rooms === 'object' ? parsed.rooms : {},
    }
  } catch {
    return emptyDirectory()
  }
}

async function writeWechatRoomDirectory(dataDir, directory) {
  const directoryPath = getWechatRoomDirectoryPath(dataDir)
  await mkdir(path.dirname(directoryPath), { recursive: true })
  await writeFile(directoryPath, JSON.stringify(directory, null, 2), 'utf8')
}

export async function rememberWechatRoom(room, dataDir = '.data/wechat') {
  if (!room?.id) return null

  const topic = String(await room.topic()).trim()
  if (!topic) return null

  const entry = {
    id: String(room.id),
    topic,
    updatedAt: new Date().toISOString(),
  }
  const writeTask = writeQueue
    .catch(() => {})
    .then(async () => {
      const directory = await readWechatRoomDirectory(dataDir)
      directory.rooms[topic] = entry
      await writeWechatRoomDirectory(dataDir, directory)
      return entry
    })
  writeQueue = writeTask.then(
    () => undefined,
    () => undefined,
  )
  return writeTask
}

export async function resolveWechatRoom(bot, roomName, dataDir = '.data/wechat') {
  const topic = String(roomName || '').trim()
  const room = await bot.Room.find({ topic })
  if (room) {
    await rememberWechatRoom(room, dataDir).catch((error) => {
      console.error(`failed to remember WeChat room "${topic}":`, error)
    })
    return { room, source: 'topic' }
  }

  const directory = await readWechatRoomDirectory(dataDir)
  const savedRoom = directory.rooms[topic]
  if (!savedRoom?.id) {
    return { room: null, source: 'missing' }
  }

  return {
    room: bot.Room.load(savedRoom.id),
    source: 'saved-id',
  }
}
