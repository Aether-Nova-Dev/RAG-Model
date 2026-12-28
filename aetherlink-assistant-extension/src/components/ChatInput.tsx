import {useState, useRef, useEffect} from 'react'
import {ArrowUp, AudioLines, Loader2, Mic, Plus, Square, TriangleAlert} from 'lucide-react'
import {ACCEPTED_FILES} from '../lib/file-check'
import {useVoiceRecorder} from '../hooks/useVoiceRecorder'

interface ChatInputProps {
  onSend: (message: string) => void
  onUploadFile?: (file: File) => void
  onStartLiveVoice?: () => void
  disabled?: boolean
}

export default function ChatInput({onSend, onUploadFile, onStartLiveVoice, disabled}: ChatInputProps) {
  const [input, setInput] = useState('')
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const {
    status: recStatus,
    elapsedSeconds,
    error: recError,
    isSupported: recSupported,
    startRecording,
    stopRecording,
    clearError,
  } = useVoiceRecorder({
    onTranscribed: (text) => {
      if (text) {
        setInput((prev) => (prev.trim() ? `${prev.trim()} ${text}` : text))
        textareaRef.current?.focus()
      }
    },
  })

  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto'
      textareaRef.current.style.height =
        Math.min(textareaRef.current.scrollHeight, 120) + 'px'
    }
  }, [input])

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = input.trim()

    if (trimmed && !disabled) {
      onSend(trimmed)
      setInput('')
    }
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSubmit(e)
    }
  }

  const hasText = input.trim().length > 0

  const isRecording = recStatus === 'recording'
  const isTranscribing = recStatus === 'transcribing'

  return (
    <div className="al-composer-wrap">
      {recError && (
        <p className="al-note al-note--error" role="alert">
          <TriangleAlert aria-hidden="true" />
          <span className="al-composer__error">{recError}</span>
          <button type="button" className="al-btn al-btn--small" onClick={clearError}>
            OK
          </button>
        </p>
      )}
      <form onSubmit={handleSubmit} className={isRecording ? 'al-composer is-recording' : 'al-composer'}>
        {onUploadFile && (
          <>
            <input
              ref={fileRef}
              type="file"
              accept={ACCEPTED_FILES}
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) onUploadFile(f)
                e.target.value = ''
              }}
            />
            <button type="button" className="al-icon-btn" disabled={disabled} onClick={() => fileRef.current?.click()} title="Upload a file" aria-label="Upload a file">
              <Plus aria-hidden="true" />
            </button>
          </>
        )}
        <textarea
          ref={textareaRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={isRecording ? `Recording… ${elapsedSeconds}s` : isTranscribing ? 'Writing your words…' : 'Ask about your files…'}
          aria-label="Your question"
          disabled={disabled}
          rows={1}
        />
        {recSupported && (
          <button
            type="button"
            className={isRecording ? 'al-icon-btn is-recording' : 'al-icon-btn'}
            disabled={disabled || isTranscribing}
            onClick={() => (isRecording ? stopRecording() : startRecording())}
            title={isRecording ? 'Stop and write my words' : 'Speak instead of typing'}
            aria-label={isRecording ? 'Stop recording' : 'Speak instead of typing'}
          >
            {isTranscribing ? <Loader2 className="al-spin" aria-hidden="true" /> : isRecording ? <Square aria-hidden="true" /> : <Mic aria-hidden="true" />}
          </button>
        )}
        {hasText || !onStartLiveVoice ? (
          <button type="submit" className="al-icon-btn al-composer__send" disabled={disabled || !hasText} title="Send" aria-label="Send">
            <ArrowUp aria-hidden="true" />
          </button>
        ) : (
          <button
            type="button"
            className="al-icon-btn al-composer__send"
            disabled={disabled || isRecording}
            onClick={onStartLiveVoice}
            title="Start live voice"
            aria-label="Start live voice"
          >
            <AudioLines aria-hidden="true" />
          </button>
        )}
      </form>
    </div>
  )
}
