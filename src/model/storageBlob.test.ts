import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// iPhone・iPad の Safari が、写真の Blob をしまうのを断ることがある（「Error preparing Blob/File data to be stored in object store」。
// ログインのあと、ドライブの写真をこの端末にしまえずに先へ進めなかった：エラーの記録 2026-12-08〜13）。
// 断られたら ArrayBuffer でしまい直し、読み出すときに Blob に戻す（storage.ts putImage・getImage・allImages）

const original = IDBObjectStore.prototype.put
const refusal = () => new DOMException('Error preparing Blob/File data to be stored in object store', 'UnknownError')
/** Blob を含むものをしまおうとした回数 */
let blobTries = 0

/** Safari のまね：Blob を含むものは断る。how：sync はその場で投げる、async は少しあとで失敗を知らせる、quota は入れ物がいっぱい */
function refuseBlobs(how: 'sync' | 'async' | 'quota') {
  IDBObjectStore.prototype.put = function (this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
    if (value && typeof value === 'object' && 'blob' in value && (value as { blob: unknown }).blob instanceof Blob) {
      blobTries++
      if (how === 'quota') throw new DOMException('いっぱい', 'QuotaExceededError')
      if (how === 'sync') throw refusal()
      const request = { result: undefined, error: refusal(), onsuccess: null, onerror: null } as unknown as IDBRequest
      setTimeout(() => (request.onerror as (() => void) | null)?.())
      return request
    }
    return original.call(this, value, key)
  } as typeof IDBObjectStore.prototype.put
}

/** しまってあるそのままの形（Blob か ArrayBuffer か） */
async function rawRecord(id: string): Promise<Record<string, unknown> | undefined> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open('sotsugyo-seisaku-report')
    open.onsuccess = () => resolve(open.result)
    open.onerror = () => reject(open.error)
  })
  return new Promise((resolve) => {
    const get = db.transaction('images', 'readonly').objectStore('images').get(id)
    get.onsuccess = () => {
      resolve(get.result)
      db.close()
    }
  })
}

const photo = (id: string, text = `写真${id}`) => ({ id, blob: new Blob([text], { type: 'image/jpeg' }), widthPx: 30, heightPx: 20 })

beforeEach(() => {
  blobTries = 0
  vi.resetModules()
})
afterEach(() => {
  IDBObjectStore.prototype.put = original
})

describe('写真をしまう：Safari が Blob をしまうのを断ったとき（エラーの記録 2026-12-08〜13）', () => {
  it('ふだんは、Blob のまましまう', async () => {
    const { putImage, getImage } = await import('./storage')
    await putImage(photo('n1'))
    expect((await rawRecord('n1'))?.blob).toBeInstanceOf(Blob)
    const got = await getImage('n1')
    expect(await got?.blob.text()).toBe('写真n1')
  })

  it('その場で断られたら、ArrayBuffer でしまい直し、読み出すときは同じ中身・種類の Blob に戻す', async () => {
    refuseBlobs('sync')
    const { putImage, getImage, allImages } = await import('./storage')
    await putImage(photo('s1'))
    const raw = await rawRecord('s1')
    expect(raw && 'blob' in raw).toBe(false)
    expect(raw?.bytes).toBeInstanceOf(ArrayBuffer)
    const got = await getImage('s1')
    expect(got).toMatchObject({ id: 's1', widthPx: 30, heightPx: 20 })
    expect(got?.blob).toBeInstanceOf(Blob)
    expect(got?.blob.type).toBe('image/jpeg')
    expect(await got?.blob.text()).toBe('写真s1')
    expect((await allImages()).find((i) => i.id === 's1')?.blob.type).toBe('image/jpeg')
    // 1回断られたら、次からは初めから ArrayBuffer でしまう（毎回断られるのを待たない）
    await putImage(photo('s2'))
    expect(blobTries).toBe(1)
    expect(await (await getImage('s2'))?.blob.text()).toBe('写真s2')
  })

  it('少しあとで断られても（しまう途中で失敗を知らせる）、同じようにしまい直す', async () => {
    refuseBlobs('async')
    const { putImage, getImage } = await import('./storage')
    await putImage(photo('a1'))
    expect(await (await getImage('a1'))?.blob.text()).toBe('写真a1')
  })

  it('入れ物がいっぱいのときは、しまい直さずに失敗を返す（今までどおり）', async () => {
    refuseBlobs('quota')
    const { putImage, getImage } = await import('./storage')
    await expect(putImage(photo('q1'))).rejects.toMatchObject({ name: 'QuotaExceededError' })
    expect(await getImage('q1')).toBeUndefined()
  })
})
