import { EditAnchorContext } from '../messages/scrollContext.js'
import { useContext, useLayoutEffect, useState, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import type { UserMessage } from '../../services/chat/types.js'
import { clearDraft, setDraftText } from '../../services/chat/drafts.js'
import { useChatStore } from '../../services/chat/store.js'
import { getVisibleMessages } from '../../services/chat/branches.js'

type Edit = Pick<UserMessage, 'id' | 'files'> & { draftKey: string }
type Start = (session: string, message: UserMessage) => void
let receiver: Start | undefined
export const startEdit: Start = (session, message) => receiver?.(session, message)

export function useComposerEdit(sessionId: string | null, input: RefObject<HTMLTextAreaElement | null>) {
  const [edit, setEdit] = useState<Edit | null>(null)
  const anchor = useContext(EditAnchorContext)
  useLayoutEffect(() => {
    if (edit) return anchor(edit.id)
  }, [anchor, edit?.id])
  const key = 'ocean:edit:' + sessionId
  const finish = () => {
    clearDraft(key)
    setEdit(null)
  }
  useLayoutEffect(() => {
    if (!sessionId) return
    const start: Start = (session, message) => {
      if (session !== sessionId) return
      if (edit?.id !== message.id) {
        flushSync(() => {
          clearDraft(key)
          setDraftText(key, message.content)
          setEdit({ id: message.id, draftKey: key, files: message.files })
        })
      }
      const el = input.current
      if (el) {
        el.focus({ preventScroll:true })
        el.setSelectionRange(el.value.length, el.value.length)
        el.scrollTop = el.scrollHeight
      }
    }
    receiver = start
    return () => { if (receiver === start) receiver = undefined }
  }, [sessionId, key, edit?.id, input])
  useLayoutEffect(() => () => { if (sessionId) clearDraft(key) }, [sessionId, key])
  useLayoutEffect(() => {
    if (!edit || !sessionId) return
    return useChatStore.subscribe((next, prev) => {
      const session = next.sessionCache[sessionId]
      if (next.importingHistory || !session || (session !== prev.sessionCache[sessionId] &&
        !getVisibleMessages(session).some(m => m.id === edit.id))) {
        setEdit(null)
        queueMicrotask(() => clearDraft(key))
      }
    })
  }, [sessionId, edit?.id, key])
  const removeOriginal = (id: string) => setEdit(e => e && ({...e, files:e.files.filter(f => f.id !== id)}))
  return { edit, finish, removeOriginal }
}
