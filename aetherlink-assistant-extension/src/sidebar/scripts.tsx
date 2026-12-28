import React from 'react'
import ReactDOM from 'react-dom/client'
import SidebarApp from './SidebarApp'
import {applySavedTheme} from '../hooks/useTheme'
import './styles.css'
import './top-bar.css'
import './courses.css'
import './documents.css'
import './ask.css'
import './composer.css'

applySavedTheme()

const root = ReactDOM.createRoot(document.getElementById('root')!)

root.render(
  <React.StrictMode>
    <SidebarApp />
  </React.StrictMode>
)
