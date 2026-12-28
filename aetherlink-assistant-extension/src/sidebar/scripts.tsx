import React from 'react'
import ReactDOM from 'react-dom/client'
import SidebarApp from './SidebarApp'
import {applySavedTheme} from '../hooks/useTheme'
import './styles.css'

applySavedTheme()

const root = ReactDOM.createRoot(document.getElementById('root')!)

root.render(
  <React.StrictMode>
    <SidebarApp />
  </React.StrictMode>
)
