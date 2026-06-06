import assert from 'assert'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { readWechatRoomDirectory, rememberWechatRoom, resolveWechatRoom } from './roomDirectory.js'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wechat-room-directory-'))
const room = {
  id: '@@room-id',
  async topic() {
    return '投标信息'
  },
}

await rememberWechatRoom(room, tmpDir)
const directory = await readWechatRoomDirectory(tmpDir)
assert.equal(directory.rooms['投标信息'].id, '@@room-id')

const found = await resolveWechatRoom(
  {
    Room: {
      async find() {
        return room
      },
      load() {
        throw new Error('saved ID fallback should not be used')
      },
    },
  },
  '投标信息',
  tmpDir,
)
assert.equal(found.room, room)
assert.equal(found.source, 'topic')

const loadedRoom = { id: '@@room-id' }
const fallback = await resolveWechatRoom(
  {
    Room: {
      async find() {
        return undefined
      },
      load(id) {
        assert.equal(id, '@@room-id')
        return loadedRoom
      },
    },
  },
  '投标信息',
  tmpDir,
)
assert.equal(fallback.room, loadedRoom)
assert.equal(fallback.source, 'saved-id')

const missing = await resolveWechatRoom(
  {
    Room: {
      async find() {
        return undefined
      },
    },
  },
  '不存在的群',
  tmpDir,
)
assert.equal(missing.room, null)
assert.equal(missing.source, 'missing')

fs.rmSync(tmpDir, { recursive: true, force: true })
console.log('wechat room directory tests passed')
