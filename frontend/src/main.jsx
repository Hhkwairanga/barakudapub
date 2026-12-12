import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import ReleaseWatcher from './components/ReleaseWatcher'
import './index.css'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <ReleaseWatcher />
      <App />
    </BrowserRouter>
  </React.StrictMode>,
)
