import {lazy, Suspense, useState} from 'react'
import {Check, Copy, FileCheck, Loader2, TriangleAlert} from 'lucide-react'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import 'katex/dist/katex.min.css'
import AetherMark from './AetherMark'

const ReactMarkdown = lazy(() => import('react-markdown'))

export interface ChatItem {
  id: string
  role: 'user' | 'assistant'
  content: string
  /** Problems and file news look different from an answer. */
  kind?: 'error' | 'file' | 'busy'
}

/** One message: your question on the right, the answer as easy to read text. */
export default function ChatMessage({message}: {message: ChatItem}) {
  const [copied, setCopied] = useState(false)

  if (message.kind) {
    const isError = message.kind === 'error'
    return (
      <p className={isError ? 'al-note al-note--error al-rise' : 'al-note al-rise'} role={isError ? 'alert' : 'status'}>
        {isError ? (
          <TriangleAlert aria-hidden="true" />
        ) : message.kind === 'busy' ? (
          <Loader2 className="al-spin" aria-hidden="true" />
        ) : (
          <FileCheck className="al-ok" aria-hidden="true" />
        )}
        {message.content}
      </p>
    )
  }

  if (message.role === 'user') {
    return <p className="al-msg-you al-rise">{message.content}</p>
  }

  function copy() {
    navigator.clipboard.writeText(message.content).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })
  }

  return (
    <article className="al-msg al-rise">
      <AetherMark size={26} />
      <div className="al-msg__body">
        <div className="al-md">
          <Suspense fallback={<p>{message.content}</p>}>
            <ReactMarkdown remarkPlugins={[remarkMath]} rehypePlugins={[rehypeKatex]}>
              {message.content}
            </ReactMarkdown>
          </Suspense>
        </div>
        <button type="button" className="al-msg__copy" onClick={copy}>
          {copied ? <Check className="al-ok" aria-hidden="true" /> : <Copy aria-hidden="true" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
    </article>
  )
}
