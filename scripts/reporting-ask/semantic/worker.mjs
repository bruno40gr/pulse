import { encoder, classify } from './encoder.mjs'
const data = modelAssets

function decode(text) {
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
}

const ready = encoder({ ...data, model: decode(data.model), wasm: decode(data.wasm) })
let queue = Promise.resolve()
self.onmessage = ({ data: { id, text } }) => {
  queue = queue.then(async () => {
    try {
      const intent = await classify(await ready, data.index, text)
      self.postMessage({ id, intent })
    } catch {
      self.postMessage({ id, intent: 'unavailable' })
    }
  })
}
