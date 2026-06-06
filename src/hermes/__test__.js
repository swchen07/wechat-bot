import { getHermesReply } from './index.js'

async function testMessage() {
  const message = await getHermesReply('请只回复：HERMES_ADAPTER_OK')
  console.log(message)
}

testMessage().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
