import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { loadArtworkLibrary } from '../shared/artwork'
import { Studio } from './Studio'
import '../base.css'
import './studio.css'

// Start fetching the sample artwork before React boots. Rendering once it
// arrives (rather than suspending) avoids React's Suspense reveal throttle.
const library = loadArtworkLibrary()
const root = createRoot(document.getElementById('root')!)

void library.then((artwork) =>
  root.render(
    <StrictMode>
      <Studio library={artwork} />
    </StrictMode>,
  ),
)
