import {
  Check, ChevronRight, FileText, GraduationCap, Info, Loader2, RefreshCw, Send, TriangleAlert, UploadCloud,
} from 'lucide-react'
import CollectionPicker from './CollectionPicker'
import SignInCard from './SignInCard'
import type {MoodleCourse, MoodleResource, RagCollection} from '../lib/rag-api'

interface CoursesPanelProps {
  isSignedIn: boolean
  onSignIn: () => void
  collections: RagCollection[]
  selectedCollectionId: string
  onSelectCollection: (id: string) => void
  onCreateCollection: (name: string) => Promise<void>
  courses: MoodleCourse[]
  status: string
  loading: boolean
  onLoad: () => void
  expanded: Record<number, boolean>
  onToggle: (courseId: number) => void
  resources: Record<number, MoodleResource[]>
  resourceStatus: Record<string, {label: string; error?: string}>
  syncing: Record<number, string>
  onSync: (course: MoodleCourse) => void
  onSend: (item: MoodleResource) => void
}

/** The LMS sends its login page instead of data when the login has ended. */
function clearMessage(status: string): string {
  if (/not valid JSON|Unexpected token|JSON\.parse/.test(status)) {
    return 'Your LMS login has ended. Sign in to the LMS again, then load your courses.'
  }
  if (/sesskey/.test(status)) return 'Open the LMS in this tab and sign in there first.'
  if (status === 'Failed to fetch') return 'The LMS cannot be reached. Check your internet and try again.'
  return status
}

/** Your LMS courses, their files, and one button to send them to Aether Link. */
export default function CoursesPanel(props: CoursesPanelProps) {
  const {courses, status, loading, onLoad, isSignedIn} = props
  const isProblem = !loading && !/^(Open any|Reading|Found)/.test(status)

  return (
    <div className="al-page al-stack">
      {isProblem && (
        <p className="al-note al-note--error" role="alert">
          <TriangleAlert aria-hidden="true" />
          {clearMessage(status)}
        </p>
      )}

      {courses.length === 0 ? (
        <div className="al-glass al-empty al-rise">
          <span className="al-empty__icon">
            <GraduationCap aria-hidden="true" />
          </span>
          <h2>Bring in your courses</h2>
          <p>Open the LMS in this tab, sign in there, and load your courses. Then send the files you want to study.</p>
          <button type="button" className="al-btn al-btn--primary al-btn--wide" onClick={onLoad} disabled={loading}>
            <RefreshCw className={loading ? 'al-spin' : undefined} aria-hidden="true" />
            {loading ? 'Loading your courses…' : 'Load my LMS courses'}
          </button>
        </div>
      ) : (
        <>
          {isSignedIn && (
            <CollectionPicker
              label="Save single files to"
              emptyLabel="No collection"
              collections={props.collections}
              value={props.selectedCollectionId}
              onChange={props.onSelectCollection}
              onCreate={props.onCreateCollection}
            />
          )}
          <div className="al-section">
            <h2>
              My courses <span className="al-count">{courses.length}</span>
            </h2>
            <button type="button" className="al-icon-btn" onClick={onLoad} disabled={loading} title="Load again" aria-label="Load courses again">
              <RefreshCw className={loading ? 'al-spin' : undefined} aria-hidden="true" />
            </button>
          </div>
          {courses.map((course) => (
            <CourseCard key={course.id} course={course} {...props} />
          ))}
        </>
      )}

      {!isSignedIn &&
        (courses.length > 0 ? (
          <SignInCard text="You can see your courses already. Sign in to send their files and ask questions about them." onSignIn={props.onSignIn} />
        ) : (
          <p className="al-note">
            <Info aria-hidden="true" />
            You can load your courses now. To send files and ask questions, sign in first.
          </p>
        ))}
    </div>
  )
}

function CourseCard({
  course, isSignedIn, expanded, onToggle, resources, resourceStatus, syncing, onSync, onSend,
}: CoursesPanelProps & {course: MoodleCourse}) {
  const isOpen = !!expanded[course.id]
  const items = resources[course.id]
  const sync = syncing[course.id]
  const step = sync?.match(/^Syncing (\d+)\/(\d+)$/)
  const isBusy = sync === 'Fetching...' || !!step
  const skipped = sync?.match(/^(\d+) skipped$/)?.[1]
  const isDone = sync === 'Synced ✓' || !!skipped
  const failed = sync === 'Retry' || /failed$/.test(sync ?? '')

  return (
    <article className="al-glass al-course al-rise">
      <div className="al-course__head">
        <button type="button" className="al-course__title" onClick={() => onToggle(course.id)} aria-expanded={isOpen}>
          <ChevronRight className={isOpen ? 'al-course__arrow is-open' : 'al-course__arrow'} aria-hidden="true" />
          <span>
            <strong>{course.fullname}</strong>
            {course.shortname && course.shortname !== course.fullname && <small>{course.shortname}</small>}
          </span>
        </button>
        <button
          type="button"
          className="al-btn al-btn--small"
          onClick={() => onSync(course)}
          disabled={!isSignedIn || isBusy}
          title={isSignedIn ? 'Send every file of this course to its own collection' : 'Sign in first'}
        >
          {isBusy ? <Loader2 className="al-spin" aria-hidden="true" /> : isDone ? <Check className="al-ok" aria-hidden="true" /> : <UploadCloud aria-hidden="true" />}
          {isBusy ? 'Sending' : skipped ? 'Done' : isDone ? 'All sent' : failed ? 'Try again' : 'Send all'}
        </button>
      </div>

      {sync && (isBusy || failed || skipped || sync === 'No files') && (
        <div className="al-course__progress" role="status">
          {step && (
            <span className="al-progress" aria-hidden="true">
              <i style={{width: `${(Number(step[1]) / Number(step[2])) * 100}%`}} />
            </span>
          )}
          <span className={failed ? 'al-bad' : undefined}>
            {step
              ? `File ${step[1]} of ${step[2]}`
              : sync === 'Fetching...'
                ? 'Looking for files…'
                : skipped
                  ? `${skipped === '1' ? '1 file was' : `${skipped} files were`} skipped. Only PDF, DOCX, PPTX, TXT, PNG and JPG files can be read.`
                : sync === 'No files'
                  ? 'This course has no files yet.'
                  : sync === 'Retry'
                    ? 'Sending stopped. Please try again.'
                    : `${sync.replace(' failed', '')} files could not be sent. Open the course to see why.`}
          </span>
        </div>
      )}

      {isOpen && (
        <ul className="al-files">
          {!items ? (
            <li className="al-files__empty">
              <Loader2 className="al-spin" aria-hidden="true" /> Looking for files…
            </li>
          ) : items.length === 0 ? (
            <li className="al-files__empty">No files found in this course.</li>
          ) : (
            items.map((item) => {
              const state = resourceStatus[item.url]
              const sent = state?.label === 'Sent ✓'
              const same = state?.label === 'Duplicate'
              const sending = state?.label === 'Sending...'
              const unsupported = state?.label === 'Not supported'
              return (
                <li key={item.url} className="al-files__item">
                  <div className="al-files__row">
                    <FileText aria-hidden="true" />
                    <a href={item.url} target="_blank" rel="noreferrer" title={item.title}>
                      {item.title}
                    </a>
                    {sent || same ? (
                      <span className="al-files__done">
                        <Check aria-hidden="true" />
                        {sent ? 'Sent' : 'Already added'}
                      </span>
                    ) : unsupported ? (
                      <span className="al-files__skipped">Skipped</span>
                    ) : (
                      <button
                        type="button"
                        className="al-btn al-btn--small"
                        disabled={!isSignedIn || sending}
                        title={isSignedIn ? undefined : 'Sign in first'}
                        onClick={() => onSend(item)}
                      >
                        {sending ? <Loader2 className="al-spin" aria-hidden="true" /> : <Send aria-hidden="true" />}
                        {sending ? 'Sending' : state?.error ? 'Try again' : 'Send'}
                      </button>
                    )}
                  </div>
                  {state?.error && <p className={unsupported ? 'al-files__why' : 'al-bad'}>{state.error}</p>}
                </li>
              )
            })
          )}
        </ul>
      )}
    </article>
  )
}
