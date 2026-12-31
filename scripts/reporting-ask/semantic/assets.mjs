import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { encoder } from './encoder.mjs'
import { examples } from './examples.mjs'

const files = {
  'onnx/model_quantized.onnx': 'afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1',
  'tokenizer.json': 'da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0',
  'tokenizer_config.json': '9261e7d79b44c8195c1cada2b453e55b00aeb81e907a6664974b4d7776172ab3',
}
export async function assets() {
  const parts = []
  for (const [path, expected] of Object.entries(files)) {
    let data
    try {
      data = readFileSync(new URL('./model/' + path.split('/').pop(), import.meta.url))
    } catch (e) {
      if (e.code !== 'ENOENT') throw e
      const response = await fetch('https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/main/' + path)
      if (!response.ok) throw Error('Could not download ' + path)
      data = Buffer.from(await response.arrayBuffer())
    }
    if (createHash('sha256').update(data).digest('hex') !== expected)
      throw Error('Unexpected model file ' + path)
    parts.push(data)
  }
  const [model, vocabulary, config] = parts
  return { model, vocabulary: JSON.parse(vocabulary), config: JSON.parse(config) }
}
export async function prepare(data) {
  const encode = await encoder(data)
  const index = []
  for (const [intent, phrases] of Object.entries(examples)) {
    for (const phrase of phrases) index.push([intent, Array.from(await encode(phrase))])
  }
  return { encode, index }
}
