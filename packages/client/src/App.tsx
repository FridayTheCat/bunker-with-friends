import { useEffect, useState } from 'react'
import { useGameStore } from './store'
import Landing from './screens/Landing'
import Lobby from './screens/Lobby'
import Play from './screens/Play'
import Host from './screens/Host'

export default function App() {
  const [path, setPath] = useState(window.location.pathname)

  useEffect(() => {
    const onPop = () => setPath(window.location.pathname)
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const screen = () => {
    if (path === '/') return <Landing />
    if (path.startsWith('/lobby/')) return <Lobby />
    if (path.startsWith('/play/')) return <Play />
    if (path.startsWith('/host/')) return <Host />
    return <Landing />
  }

  return (
    <div className="min-h-screen bunker-bg text-slate-200 selection:bg-acid-500/30">
      {screen()}
    </div>
  )
}
