import { createHash } from 'node:crypto'
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'

export interface FileBlobStore {
  put(userId: string, fileId: string, data: Uint8Array): Promise<string>
  get(storageKey: string): Promise<Uint8Array | null>
  delete(storageKey: string): Promise<void>
}

const UUID_PATTERN = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i

export class FilesystemBlobStore implements FileBlobStore {
  private readonly root: string
  constructor(rootDir: string) {
    this.root = resolve(rootDir)
  }

  private safeKey(userId: string, fileId: string): string {
    if (!UUID_PATTERN.test(fileId)) throw new Error('Invalid file id')
    const userHash = createHash('sha256').update(userId).digest('hex').slice(0, 32)
    return `${userHash}/${fileId.toLowerCase()}`
  }

  private resolveKey(storageKey: string): string {
    if (!/^[\da-f]{32}\/[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/.test(storageKey)) {
      throw new Error('Invalid storage key')
    }
    const target = resolve(this.root, storageKey)
    if (!target.startsWith(this.root)) throw new Error('Path traversal rejected')
    return target
  }

  async put(userId: string, fileId: string, data: Uint8Array): Promise<string> {
    const key = this.safeKey(userId, fileId)
    const target = this.resolveKey(key)
    await mkdir(dirname(target), { recursive: true })
    const temp = join(dirname(target), `.${fileId.toLowerCase()}.${crypto.randomUUID()}.tmp`)
    await writeFile(temp, data)
    await rename(temp, target)
    return key
  }

  async get(storageKey: string): Promise<Uint8Array | null> {
    try {
      const target = this.resolveKey(storageKey)
      const buffer = await readFile(target)
      return new Uint8Array(buffer)
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return null
      throw error
    }
  }

  async delete(storageKey: string): Promise<void> {
    try {
      const target = this.resolveKey(storageKey)
      await unlink(target)
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') throw error
    }
  }
}
