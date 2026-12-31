import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { PAGE_BOOTSTRAP_SOURCE } from '../src/page-bootstrap.ts'

/**
 * The bootstrap runs as a head IIFE on the index page. The vm sandbox models
 * the few browser globals it touches so the polyfills can be exercised without
 * a DOM.
 */
type BootEnv = Record<string, unknown> & {
  Object: ObjectConstructor
  Uint8Array: Uint8ArrayConstructor
}

function bootPage(init?: (env: BootEnv) => void): BootEnv {
  const env: BootEnv = { Object, Function, Error, TypeError, Uint8Array, console }
  env.globalThis = env
  init?.(env)
  vm.createContext(env)
  vm.runInContext(PAGE_BOOTSTRAP_SOURCE, env)
  return env
}

/** A crypto stub whose getRandomValues fills deterministic bytes. */
function fakeCrypto(withRandomUUID = false): Record<string, unknown> {
  const crypto: Record<string, unknown> = {
    getRandomValues(buffer: Uint8Array) {
      for (let i = 0; i < buffer.length; i++) buffer[i] = (i * 17 + 3) & 0xff
      return buffer
    },
  }
  if (withRandomUUID) crypto.randomUUID = () => 'native-uuid'
  return crypto
}

describe('page bootstrap', () => {
  it('does not contain a script closer that would break the index tap', () => {
    assert.equal(PAGE_BOOTSTRAP_SOURCE.includes('</script>'), false)
  })

  it('polyfills crypto.randomUUID over a non-secure context', () => {
    const env = bootPage(sandbox => { sandbox.crypto = fakeCrypto() })
    const crypto = env.crypto as { randomUUID: () => string }
    assert.equal(typeof crypto.randomUUID, 'function')
    assert.match(
      crypto.randomUUID(),
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    )
  })

  it('keeps a browser-provided crypto.randomUUID', () => {
    const env = bootPage(sandbox => { sandbox.crypto = fakeCrypto(true) })
    const crypto = env.crypto as { randomUUID: () => string }
    assert.equal(crypto.randomUUID(), 'native-uuid')
  })

  it('polyfills AbortSignal.any for older mobile browsers', () => {
    const env = bootPage(sandbox => {
      sandbox.crypto = fakeCrypto()
      sandbox.AbortController = AbortController
      // A browser whose AbortSignal constructor lacks the `any` static.
      sandbox.AbortSignal = function () {} as unknown as typeof AbortSignal
    })
    const AS = env.AbortSignal as {
      any: (signals: Array<{ aborted: boolean, addEventListener: () => void }>) => { aborted: boolean }
    }
    assert.equal(typeof AS.any, 'function')
    const result = AS.any([{ aborted: true, addEventListener() {} }])
    assert.equal(result.aborted, true)
  })
})
