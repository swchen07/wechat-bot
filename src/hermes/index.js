import { askHermes } from '../adapters/hermes.js'

/**
 * @param {string} prompt - 用户消息（含 ---USER_MESSAGE--- 结构）
 * @param {object} context - { roomName?, alias?, channel }
 */
export async function getHermesReply(prompt, context = {}) {
  return askHermes(prompt, context)
}
