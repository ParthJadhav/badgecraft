import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import type { ArtworkId } from '../shared/artwork'
import google from '/logos/google.svg?raw'
import apple from '/logos/apple.svg?raw'
import meta from '/logos/meta.svg?raw'
import atlassian from '/logos/atlassian.svg?raw'
import bloom from '/glass/bloom.svg?raw'
import heart from '/glass/heart.svg?raw'
import star from '/glass/star.svg?raw'
import drop from '/glass/drop.svg?raw'
import { Studio } from './Studio'
import '../base.css'
import './studio.css'

// Keep the small sample set in the Studio chunk so even a saved draft can
// open without waiting for the gallery files to download.
const library = { google, apple, meta, atlassian, bloom, heart, star, drop } satisfies Record<ArtworkId, string>

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Studio library={library} />
  </StrictMode>,
)
