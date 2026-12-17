import { backupsPaused, recordHistory } from '../storageHealth.js'
import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import { toSessionSummary, type Session, type SessionSummary } from './types.js'

/** IndexedDB 存储结构版本；新增或调整存储、索引时递增。 */
const DB_VERSION = 12

/** 文件原件按附件的本地 id 存储，所有引用同一 id 的消息共用一份；用于缩略图、打开查看，以及没有 serverId 时补传。 */
export type StoredFile = {
  id: string
  blob: Blob
}

/** 导入前快照：完整历史 ZIP，仅用于撤销最近一次导入。 */
export type StoredBackup = {
  id: string
  name: string
  blob: Blob
  createdAt: number
}

/** 文件引用留在摘要中，删除会话时通过索引判断原件是否仍被引用。 */
type StoredSessionSummary = SessionSummary & { fileIds: string[] }

interface ChatDB extends DBSchema {
  /** 当前使用的会话，界面读写都在这里 */
  sessions: { key: string; value: Session }
  sessionSummaries: {
    key: string
    value: StoredSessionSummary
    indexes: { fileIds: string }
  }
  /** 当前使用的文件原件 */
  files: { key: string; value: StoredFile }
  /**
   * 历史导入的暂存：导入过程中会话与原件只写入这两个存储，`sessions` / `files` 保持不变；
   * 全部校验通过后在一个事务中替换正式数据并清空暂存，失败时只清空暂存。
   */
  sessionsStaging: { key: string; value: Session }
  filesStaging: { key: string; value: StoredFile }
  /** 最近一次导入前的完整快照；与正式会话分开，导入替换时不会清掉。 */
  backups: { key: string; value: StoredBackup }
}

let dbPromise: Promise<IDBPDatabase<ChatDB>> | null = null

const storedSummary = (session: Session): StoredSessionSummary => ({
  ...toSessionSummary(session),
  fileIds: [
    ...new Set(
      session.messages.flatMap((message) =>
        message.role === 'user' ? message.files.map((file) => file.id) : []
      )
    ),
  ],
})

const abortTransaction = (tx: { abort(): void }) => {
  try {
    tx.abort()
  } catch {
    // 事务已因请求失败中止。
  }
}

// 每个操作拿到连接后立即创建事务；IndexedDB 按创建顺序执行范围重叠的事务，读取总能看到之前发起的写入。
const getDB = () =>
  (dbPromise ??= openDB<ChatDB>('chat-demo', DB_VERSION, {
    terminated() {
      dbPromise = null
    },
    blocking(_old, _next, event) {
      const connection = event.target as IDBDatabase
      connection.close()
      dbPromise = null
    },
    upgrade(db, _oldVersion, _newVersion, tx) {
      if (_oldVersion === 0) {
        recordHistory(false)
      }
      // 初始化当前格式需要的存储与索引，不迁移旧消息。
      for (const name of [
        'sessions',
        'files',
        'sessionsStaging',
        'filesStaging',
        'backups',
      ] as const) {
        if (!db.objectStoreNames.contains(name)) {
          db.createObjectStore(name, { keyPath: 'id' })
        }
      }
      const summaries = db.objectStoreNames.contains('sessionSummaries')
        ? tx.objectStore('sessionSummaries')
        : db.createObjectStore('sessionSummaries', { keyPath: 'id' })
      if (!summaries.indexNames.contains('fileIds')) {
        summaries.createIndex('fileIds', 'fileIds', { multiEntry: true })
      }
    },
  }).catch((error: unknown) => {
    // 打开失败后允许界面重试，避免一直复用已拒绝的 Promise。
    dbPromise = null
    throw error
  }))

// Read only keys and small summaries on the healthy path. Rebuild missing
// entries from the originals in the same transaction, never the reverse.
export const inspectHistory = async (): Promise<SessionSummary[]> => {
  const tx = (await getDB()).transaction(['sessions', 'sessionSummaries', 'backups'], 'readwrite')
  const sessions = tx.objectStore('sessions')
  const summaries = tx.objectStore('sessionSummaries')
  const inspect = async () => {
    try {
      const [keys, rows] = await Promise.all([sessions.getAllKeys(), summaries.getAll()])
      if (!keys.length && (await tx.objectStore('backups').count('auto'))) {
        recordHistory(false, false, true)
      }
      const originals = new Set(keys)
      if (rows.some((row) => !originals.has(row.id))) {
        throw new Error('History has summaries without originals')
      }
      const known = new Set(rows.map((row) => row.id))
      for (const id of keys) {
        if (known.has(id)) {
          continue
        }
        const session = await sessions.get(id)
        if (!session || session.id !== id) {
          throw new Error('Invalid session key')
        }
        const entry = storedSummary(session)
        await summaries.put(entry)
        rows.push(entry)
      }
      return rows.map(toSessionSummary)
    } catch (error) {
      abortTransaction(tx)
      throw error
    }
  }
  const [result] = await Promise.all([inspect(), tx.done])
  recordHistory(result.length > 0)
  return result
}

const changeKey = 'chat-demo:history-change'
export const watchHistory = (notify: (id: string | null) => void) => {
  const onChange = (event: StorageEvent) => {
    if (event.key !== changeKey || !event.newValue) {
      return
    }
    notify(event.newValue.slice(event.newValue.indexOf(':') + 1) || null)
  }
  window.addEventListener('storage', onChange)
  return () => window.removeEventListener('storage', onChange)
}

const changed = (id = '') => {
  try {
    localStorage.setItem(changeKey, Math.random().toString(36) + ':' + id)
  } catch {
    // A foreground refresh also reconciles the list.
  }
}

export const loadSessionSummaries = async (): Promise<SessionSummary[]> =>
  (await (await getDB()).getAll('sessionSummaries')).map(toSessionSummary)

export const loadSession = async (id: string): Promise<Session | undefined> =>
  (await getDB()).get('sessions', id)

/** 一个事务里读多段会话（历史搜索用）：比逐段开事务快得多，尤其在 iOS 上 */
export const loadSessions = async (ids: string[]): Promise<(Session | undefined)[]> => {
  const tx = (await getDB()).transaction('sessions', 'readonly')
  const sessions = await Promise.all(ids.map((id) => tx.store.get(id)))
  await tx.done
  return sessions
}

export const saveSession = async (session: Session, files: StoredFile[] = []): Promise<void> => {
  const summary = storedSummary(session)
  const tx = (await getDB()).transaction(['sessions', 'sessionSummaries', 'files'], 'readwrite')
  await Promise.all([
    (async () => {
      try {
        for (const file of files) {
          await tx.objectStore('files').put(file)
        }
        await tx.objectStore('sessions').put(session)
        await tx.objectStore('sessionSummaries').put(summary)
      } catch (error) {
        abortTransaction(tx)
        throw error
      }
    })(),
    tx.done,
  ])
  recordHistory(true)
  changed(session.id)
}

/** 未打开的会话也可重命名，只读取该会话，原子更新详情和列表。 */
export const renameSession = (id: string, title: string) => updateSessionMeta(id, { title })

/** 只改标题、置顶这类元数据，不动消息 */
export const updateSessionMeta = async (
  id: string,
  patch: Partial<Pick<Session, 'title' | 'pinned'>>
): Promise<void> => {
  const tx = (await getDB()).transaction(['sessions', 'sessionSummaries'], 'readwrite')
  await Promise.all([
    (async () => {
      try {
        const sessions = tx.objectStore('sessions')
        const session = await sessions.get(id)
        if (session) {
          Object.assign(session, patch)
          if (!session.pinned) {
            delete session.pinned
          }
          await sessions.put(session)
          await tx.objectStore('sessionSummaries').put(storedSummary(session))
        }
      } catch (error) {
        abortTransaction(tx)
        throw error
      }
    })(),
    tx.done,
  ])
  changed(id)
}

/** 删除会话，仅清理已无会话引用的本地原件；远端文件不删。 */
export const deleteSession = async (sessionId: string): Promise<void> => {
  let remaining = 0
  const tx = (await getDB()).transaction(['sessions', 'sessionSummaries', 'files'], 'readwrite')
  await Promise.all([
    (async () => {
      try {
        const summaries = tx.objectStore('sessionSummaries')
        const summary = await summaries.get(sessionId)
        await tx.objectStore('sessions').delete(sessionId)
        await summaries.delete(sessionId)
        remaining = await tx.objectStore('sessions').count()
        for (const id of summary?.fileIds ?? []) {
          if ((await summaries.index('fileIds').count(id)) === 0) {
            await tx.objectStore('files').delete(id)
          }
        }
      } catch (error) {
        abortTransaction(tx)
        throw error
      }
    })(),
    tx.done,
  ])
  recordHistory(remaining > 0, remaining === 0 && !backupsPaused())
  changed(sessionId)
}

/** 删除不再被任何会话引用的附件原件（按轮删除消息后调用）。 */
export const deleteUnreferencedFiles = async (ids: Iterable<string>): Promise<void> => {
  const tx = (await getDB()).transaction(['sessionSummaries', 'files'], 'readwrite')
  await Promise.all([
    (async () => {
      try {
        for (const id of ids) {
          if ((await tx.objectStore('sessionSummaries').index('fileIds').count(id)) === 0) {
            await tx.objectStore('files').delete(id)
          }
        }
      } catch (error) {
        abortTransaction(tx)
        throw error
      }
    })(),
    tx.done,
  ])
}

const putFiles = async (store: 'files' | 'filesStaging', files: StoredFile[]) => {
  const tx = (await getDB()).transaction(store, 'readwrite')
  await Promise.all([...files.map((file) => tx.store.put(file)), tx.done])
}

export const saveFiles = (files: StoredFile[]): Promise<void> => putFiles('files', files)

export const loadFile = async (id: string): Promise<Blob | undefined> =>
  (await (await getDB()).get('files', id))?.blob

/** 清空导入暂存：开始导入前清除上次中断（如关闭页面）遗留的数据，导入失败后清除本次写入。 */
/**
 * 导入的图片直接写进正式的 files 仓库（同一个文件 ID 就是同一张图），不再先放暂存再整体搬一遍：
 * 大归档导入时少占一倍空间，提交也不用在一个事务里复制全部图片。
 * 这里记下本次新写入的 ID，导入失败时把其中旧会话没用到的删掉。
 */
const stagedFileIds = new Set<string>()

export const clearStaging = async (): Promise<void> => {
  const tx = (await getDB()).transaction(['sessionsStaging', 'filesStaging'], 'readwrite')
  await Promise.all([
    tx.objectStore('sessionsStaging').clear(),
    tx.objectStore('filesStaging').clear(),
    tx.done,
  ])
  if (stagedFileIds.size > 0) {
    const ids = [...stagedFileIds]
    stagedFileIds.clear()
    await deleteUnreferencedFiles(ids)
  }
}

export const addStagingSession = async (session: Session): Promise<void> => {
  await (await getDB()).add('sessionsStaging', session)
}

/** 批量写暂存会话，导入大归档时减少事务次数。 */
export const addStagingSessions = async (sessions: Session[]): Promise<void> => {
  if (sessions.length === 0) {
    return
  }
  const tx = (await getDB()).transaction('sessionsStaging', 'readwrite')
  await Promise.all([...sessions.map((session) => tx.store.add(session)), tx.done])
}

export const saveStagingFiles = async (files: StoredFile[]): Promise<void> => {
  const tx = (await getDB()).transaction('files', 'readwrite')
  await Promise.all([
    ...files.map(async (file) => {
      if ((await tx.store.getKey(file.id)) === undefined) {
        stagedFileIds.add(file.id)
      }
      await tx.store.put(file)
    }),
    tx.done,
  ])
}

/** 图片位于会话 JSON 之后；全部读完后回填具体 MIME，保留归档给出的 isImage 标识。 */
export const updateStagingFileTypes = async (
  types: ReadonlyMap<string, string>,
  sessionIds?: ReadonlySet<string>
): Promise<void> => {
  if (sessionIds && sessionIds.size === 0) {
    return
  }
  const tx = (await getDB()).transaction('sessionsStaging', 'readwrite')
  await Promise.all([
    (async () => {
      try {
        const update = (session: Session): boolean => {
          let changed = false
          for (const message of session.messages) {
            if (message.role !== 'user') {
              continue
            }
            for (const file of message.files) {
              const type = types.get(file.id) ?? ''
              if (file.mimeType !== type) {
                file.mimeType = type
                changed = true
              }
            }
          }
          return changed
        }
        if (sessionIds) {
          for (const id of sessionIds) {
            const session = await tx.store.get(id)
            if (session && update(session)) {
              await tx.store.put(session)
            }
          }
        } else {
          for (let cursor = await tx.store.openCursor(); cursor; cursor = await cursor.continue()) {
            if (update(cursor.value)) {
              await cursor.update(cursor.value)
            }
          }
        }
      } catch (error) {
        abortTransaction(tx)
        throw error
      }
    })(),
    tx.done,
  ])
}

/**
 * 导入完成后用暂存替换正式数据：同一事务中替换会话、摘要和原件，并清空暂存。
 * 逐条游标复制，同一时间只读取一条记录；事务失败时整体回滚，正式数据不变。
 */
export const commitStaging = async (
  expected: Set<string>,
  { allowEmpty, snapshot }: { allowEmpty?: boolean; snapshot?: StoredBackup }
): Promise<SessionSummary[]> => {
  const summaries: SessionSummary[] = []
  const tx = (await getDB()).transaction(
    ['sessions', 'sessionSummaries', 'files', 'sessionsStaging', 'filesStaging', 'backups'],
    'readwrite'
  )
  const run = async () => {
    try {
      const sessions = tx.objectStore('sessions')
      const summaryStore = tx.objectStore('sessionSummaries')
      const current = await sessions.getAllKeys()
      if (current.length !== expected.size || current.some((id) => !expected.has(id))) {
        throw new Error('History changed during import')
      }
      const staged = await tx.objectStore('sessionsStaging').count()
      if (allowEmpty ? staged !== 0 : staged === 0) {
        throw new Error('Unexpected staged history size')
      }
      // Invalid imports and failed commits must leave even the previous snapshot intact.
      if (snapshot) {
        await tx.objectStore('backups').put(snapshot)
      }
      await sessions.clear()
      await summaryStore.clear()
      const referenced = new Set<string>()
      for (
        let cursor = await tx.objectStore('sessionsStaging').openCursor();
        cursor;
        cursor = await cursor.continue()
      ) {
        await sessions.put(cursor.value)
        const summary = storedSummary(cursor.value)
        await summaryStore.put(summary)
        summaries.push(toSessionSummary(summary))
        for (const id of summary.fileIds) {
          referenced.add(id)
        }
      }
      await tx.objectStore('sessionsStaging').clear()
      // 旧版本留下的暂存图片也一并搬过来
      for (
        let cursor = await tx.objectStore('filesStaging').openCursor();
        cursor;
        cursor = await cursor.continue()
      ) {
        await tx.objectStore('files').put(cursor.value)
      }
      await tx.objectStore('filesStaging').clear()
      // 新历史用不到的旧图片在同一个事务里删掉：要么整体替换成功，要么什么都不变
      const files = tx.objectStore('files')
      for (let cursor = await files.openKeyCursor(); cursor; cursor = await cursor.continue()) {
        if (!referenced.has(cursor.key)) {
          await files.delete(cursor.key)
        }
      }
    } catch (error) {
      // 同步抛出的错误不会让事务自动回滚，需显式中止，避免只提交清空和部分移入。
      abortTransaction(tx)
      throw error
    }
  }
  await Promise.all([run(), tx.done])
  stagedFileIds.clear()
  recordHistory(summaries.length > 0, true)
  changed()
  // 直接返回本次提交的列表，调用方无需在替换成功后再发起可能失败的读取。
  return summaries
}

/** 导入前快照：覆盖写，只保留最近一次。 */
export const saveBackup = async (backup: StoredBackup): Promise<void> => {
  await (await getDB()).put('backups', backup)
}

export const loadBackup = async (id = 'pre-import'): Promise<StoredBackup | undefined> =>
  (await getDB()).get('backups', id)

export const deleteBackup = async (id = 'pre-import'): Promise<void> => {
  await (await getDB()).delete('backups', id)
}

/** 本地存储失败不打断对话，只在控制台留痕 */
export const reportStorageError = (action: string) => (error: unknown) => {
  // eslint-disable-next-line no-console
  console.error(`[storage] ${action} failed`, error)
}
