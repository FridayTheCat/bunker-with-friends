import React, { Component, ErrorInfo, ReactNode } from 'react'

interface Props {
  children: ReactNode
}
interface State {
  hasError: boolean
  error: string | null
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, error: null }

  static getDerivedStateFromError(_error: Error): State {
    return { hasError: true, error: 'Произошла ошибка при рендеринге приложения' }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('ErrorBoundary caught an error:', error.message, info.componentStack)
  }

  handleReload = () => {
    this.setState({ hasError: false, error: null })
    window.location.reload()
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen p-6 bg-[#0b0f14] text-slate-200 flex flex-col items-center justify-center">
          <div className="panel p-8 max-w-md w-full text-center">
            <h2 className="text-acid-400 font-bold text-lg mb-2">Ошибка рендеринга</h2>
            <p className="text-sm text-slate-400 mb-4 break-words">{this.state.error ?? 'Неизвестная ошибка'}</p>
            <button
              onClick={this.handleReload}
              className="px-4 py-2 border border-acid-500/50 rounded text-acid-400 hover:bg-acid-500/20"
            >
              Перезагрузить
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

export default ErrorBoundary
