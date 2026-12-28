import {LogIn} from 'lucide-react'
import AetherMark from './AetherMark'

/** Shown where a page needs the AetherLink account. */
export default function SignInCard({text, onSignIn}: {text: string; onSignIn: () => void}) {
  return (
    <div className="al-glass al-empty al-rise">
      <AetherMark size={46} />
      <h2>Sign in to Aether Link</h2>
      <p>{text}</p>
      <button type="button" className="al-btn al-btn--primary" onClick={onSignIn}>
        <LogIn aria-hidden="true" />
        Sign in
      </button>
    </div>
  )
}
