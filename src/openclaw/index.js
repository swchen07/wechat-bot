import { askOpenclaw } from '../adapters/openclaw.js'

/**
 * @param {string} prompt - 用户消息（含 ---USER_MESSAGE--- 结构）
 * @param {object} context - { roomName?, alias?, channel }
 */
export async function getOpenclawReply(prompt, context = {}) {
  return askOpenclaw(prompt, context)
}
