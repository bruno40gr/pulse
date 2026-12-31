import { Tokenizer } from '@huggingface/tokenizers'
import { env, InferenceSession, Tensor } from 'onnxruntime-web/wasm'

// Sentence-transformers mean pooling followed by unit normalization.
export async function encoder({ model, vocabulary, config, wasm, runtime }) {
  env.wasm.numThreads = 1
  env.wasm.initTimeout = 20000
  if (runtime)
    env.wasm.wasmPaths = {
      wasm: URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' })),
      mjs: URL.createObjectURL(new Blob([runtime], { type: 'text/javascript' })),
    }
  const tokenizer = new Tokenizer(vocabulary, config)
  const session = await InferenceSession.create(model, { executionProviders: ['wasm'] })
  return async (text) => {
    const { ids } = tokenizer.encode(text)
    if (ids.length > 256) throw Error('Prompt too long')
    const tensor = (values) => new Tensor('int64', BigInt64Array.from(values, BigInt), [1, ids.length])
    const { last_hidden_state: output } = await session.run({
      input_ids: tensor(ids),
      attention_mask: tensor(ids.map(() => 1)),
      token_type_ids: tensor(ids.map(() => 0)),
    })
    const pooled = new Float32Array(output.dims[2])
    for (let i = 0; i < output.data.length; i++) pooled[i % pooled.length] += output.data[i]
    const norm = Math.hypot(...pooled)
    return pooled.map((x) => x / norm)
  }
}

export async function classify(encode, index, text) {
  const vector = await encode(text)
  const scores = new Map()
  for (const [intent, example] of index) {
    const score = vector.reduce((sum, n, i) => sum + n * example[i], 0)
    scores.set(intent, Math.max(scores.get(intent) ?? -1, score))
  }
  const [[intent, score], [, runner]] = Array.from(scores).sort((a, b) => b[1] - a[1])
  return score >= 0.51 && score - runner >= 0.045 ? intent : 'unclear'
}
