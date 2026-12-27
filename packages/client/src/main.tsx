import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { SocketProvider } from './hooks/useSocket'
import ErrorBoundary from './components/ErrorBoundary'
import './styles/global.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <SocketProvider>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </SocketProvider>
  </React.StrictMode>
)
