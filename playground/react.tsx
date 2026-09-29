import { StrictMode, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { MetallicBadge, type MetallicBadgeRef } from 'metallic-badge/react'

const metals = ['gold', 'silver', 'rose-gold', 'copper', 'platinum', 'black-chrome'] as const
let readyCount = 0

function App() {
  const [metal, setMetal] = useState<(typeof metals)[number]>('gold')
  const [locked, setLocked] = useState(false)
  const hero = useRef<MetallicBadgeRef>(null)
  const onReady = () => {
    readyCount++
    if (readyCount >= 3) window.__ready = true
  }
  return (
    <main>
      <header>
        <h1>React</h1>
        <p>
          <code>{'<MetallicBadge svg="./svgs/lightning.svg" metal="gold" />'}</code>
        </p>
        <nav>
          <a href="./index.html">Gallery</a> · <a href="./studio.html">Studio</a> · <a href="./react.html">React</a> · <a href="./vue.html">Vue</a> ·{' '}
          <a href="./element.html">Web Component</a>
        </nav>
      </header>
      <div style={{ display: 'flex', gap: 24, alignItems: 'center', flexWrap: 'wrap' }}>
        <MetallicBadge
          ref={hero}
          svg="./svgs/lightning.svg"
          metal={metal}
          locked={locked}
          interaction="drag"
          size={280}
          alt="Lightning award"
          onReady={onReady}
        />
        <MetallicBadge svg="./svgs/trophy.svg" frame="hexagon" metal={metal} size={200} onReady={onReady} />
        <MetallicBadge
          svg="./svgs/heart.svg"
          metal="silver"
          accent="candy"
          relief={{ depth: 0.06 }}
          size={200}
          onReady={onReady}
        />
      </div>
      <p style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 24 }}>
        {metals.map((m) => (
          <button key={m} onClick={() => setMetal(m)} aria-pressed={m === metal}>
            {m}
          </button>
        ))}
        <button onClick={() => hero.current?.spin()}>spin</button>
        <button onClick={() => setLocked((v) => !v)}>{locked ? 'unlock' : 'lock'}</button>
      </p>
    </main>
  )
}

declare global {
  interface Window {
    __ready: boolean
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
