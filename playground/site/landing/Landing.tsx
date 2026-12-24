import type { BadgeOptions, MaterialInput, MaterialPreset } from 'badgecraft'
import { Badgecraft } from 'badgecraft/react'
import { useEffect, useRef, useState } from 'react'
import { version } from '../../../package.json'
import { CDN_ELEMENT, INSTALL } from '../shared/install'
import { samples, type Sample } from '../shared/samples'
import { FrameworkIcon } from '../shared/framework-icons'
import { copyText, markReady } from '../shared/hooks'
import { ArrowIcon, CheckIcon, CodeIcon, CopyIcon, DownloadIcon, GithubIcon, Logo, SparkleIcon, UploadIcon } from '../shared/icons'
import { label, swatch } from '../shared/finishes'

const REPO = 'https://github.com/ParthJadhav/badgecraft'

export function Landing() {
  return (
    <>
      <SiteHeader />
      <main>
        <Hero />
        <Steps />
        <Gallery />
        <CodeSection />
        <FinalCall />
      </main>
      <SiteFooter />
    </>
  )
}

function SiteHeader() {
  return (
    <header className="site-header">
      <div className="container site-header-inner">
        <a className="brand" href="./index.html">
          <Logo />
          <span className="brand-name">badgecraft</span>
        </a>
        <nav className="site-nav" aria-label="Main">
          <a href="#examples">Examples</a>
          <a href="#code">Docs</a>
          <a href={REPO} className="site-nav-icon" aria-label="GitHub repository">
            <GithubIcon />
          </a>
          <a className="btn btn-primary" href="./studio.html">Open Studio</a>
        </nav>
      </div>
    </header>
  )
}

const heroFinishes: MaterialPreset[] = ['gold', 'silver', 'rose-gold', 'black-chrome']
/** Full gloss mirrors the key light as the badge floats, which turns the butterfly's navy grey. */
const heroEnamel: MaterialInput = { preset: 'enamel', clearcoat: 0, ior: 1.2 }

function Hero() {
  const [metal, setMetal] = useState<MaterialPreset>('gold')
  return (
    <section className="hero container" aria-labelledby="hero-title">
      <div className="hero-copy">
        <p className="eyebrow"><SparkleIcon width={13} height={13} /> Free &amp; open source</p>
        <h1 id="hero-title">Turn any SVG into a badge worth&nbsp;earning.</h1>
        <p className="hero-lede">
          Drop in an icon, logo, or illustration. Get a real-time 3D enamel pin that catches the light. Download it as a PNG, or ship it in your app with one component.
        </p>
        <div className="hero-actions">
          <a className="btn btn-primary btn-lg" href="./studio.html">
            Design your badge <ArrowIcon />
          </a>
          <InstallChip />
        </div>
        <p className="hero-meta">No sign-up. Your artwork never leaves your browser.</p>
      </div>
      <div className="hero-visual">
        <div className="hero-glow" aria-hidden="true" />
        <div className="hero-badge">
          <Badgecraft
            svg="./butterfly.svg"
            metal={metal}
            enamel={heroEnamel}
            rim={0.017} /* as wide as the artwork's own outline */
            interaction="drag"
            idle="float"
            size="100%"
            alt={`Butterfly badge in ${label(metal).toLowerCase()}`}
            onReady={markReady}
          />
        </div>
        <fieldset className="hero-finishes">
          <legend>Try a finish · drag the badge to spin it</legend>
          <div>
            {heroFinishes.map((name) => (
              <label key={name} className="finish-chip">
                <input type="radio" name="hero-metal" value={name} checked={metal === name} onChange={() => setMetal(name)} className="choice-input" />
                <span className="finish-dot" style={{ background: swatch(name) }} aria-hidden="true" />
                {label(name)}
              </label>
            ))}
          </div>
        </fieldset>
      </div>
    </section>
  )
}

function InstallChip() {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1600)
    return () => clearTimeout(timer)
  }, [copied])
  return (
    <button type="button" className="install-chip" onClick={async () => setCopied(await copyText(INSTALL))} aria-label={copied ? 'Install command copied' : `Copy “${INSTALL}”`}>
      <span className="install-prompt" aria-hidden="true">$</span>
      <code>{INSTALL}</code>
      {copied ? <CheckIcon width={14} height={14} /> : <CopyIcon width={14} height={14} />}
    </button>
  )
}

const steps = [
  { icon: <UploadIcon width={18} height={18} />, title: 'Bring your artwork', text: 'Any SVG works: flat icons, outlined logos, full-colour illustrations. Colours become enamel, lines become metal wire.' },
  { icon: <SparkleIcon width={18} height={18} />, title: 'Pick a finish', text: 'Fifteen metals, six enamels, eight frames. Every change renders live, and every change can be undone.' },
  { icon: <DownloadIcon width={18} height={18} />, title: 'Take it anywhere', text: 'Download a transparent PNG up to 2048 px, or copy working code for React, Vue, Web Components, or plain HTML.' },
]

function Steps() {
  return (
    <section className="section container" aria-labelledby="steps-title">
      <div className="section-head">
        <h2 id="steps-title">Three steps. About a minute.</h2>
        <p>The Studio walks you through it. No design or 3D skills needed.</p>
      </div>
      <ol className="steps">
        {steps.map((step, index) => (
          <li key={step.title} className="step-card">
            <div className="step-card-top">
              <span className="step-card-icon">{step.icon}</span>
              <span className="step-card-number">0{index + 1}</span>
            </div>
            <h3>{step.title}</h3>
            <p>{step.text}</p>
          </li>
        ))}
      </ol>
      <a className="text-link" href="./studio.html">Open the Studio <ArrowIcon width={14} height={14} /></a>
    </section>
  )
}

function Gallery() {
  return (
    <section className="section container" id="examples" aria-labelledby="gallery-title">
      <div className="section-head">
        <h2 id="gallery-title">Made from ordinary SVGs</h2>
        <p>Hover to tilt. Pick any badge to use it as your starting point.</p>
      </div>
      <ul className="gallery">
        {samples.map((sample) => (
          <li key={sample.id}>
            <GalleryCard sample={sample} />
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Badges mount as they approach the viewport, so the page loads with no WebGL work below the fold. */
function GalleryCard({ sample }: { sample: Sample }) {
  const card = useRef<HTMLAnchorElement>(null)
  const [near, setNear] = useState(false)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const element = card.current
    if (!element) return
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setNear(true)
        observer.disconnect()
      }
    }, { rootMargin: '240px 0px' })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const options: BadgeOptions = { ...sample.options, interaction: 'tilt' }
  return (
    <a ref={card} className="gallery-card" href={`./studio.html?sample=${encodeURIComponent(sample.id)}`} aria-label={`Customize ${sample.title} in the Studio`}>
      <div className={ready ? 'gallery-art is-ready' : 'gallery-art'}>
        <img className="gallery-placeholder" src={sample.options.svg} alt="" width="120" height="120" loading="lazy" decoding="async" />
        {near && <Badgecraft {...options} size="100%" style={{ position: 'absolute', inset: 0 }} alt={sample.title} onReady={() => setReady(true)} />}
      </div>
      <div className="gallery-text">
        <span className="gallery-title">{sample.title}</span>
        <span className="gallery-sub">{sample.sub}</span>
      </div>
      <span className="gallery-cta" aria-hidden="true">Customize <ArrowIcon width={13} height={13} /></span>
    </a>
  )
}

const snippets = {
  react: { label: 'React', file: 'Award.tsx', code: `import { Badgecraft } from 'badgecraft/react'\n\nexport function Award() {\n  return (\n    <Badgecraft\n      svg="/award.svg"\n      metal="gold"\n      size={200}\n      alt="Top contributor"\n    />\n  )\n}` },
  vue: { label: 'Vue', file: 'Award.vue', code: `<script setup>\nimport { Badgecraft } from 'badgecraft/vue'\n</script>\n\n<template>\n  <Badgecraft\n    svg="/award.svg"\n    metal="gold"\n    :size="200"\n    alt="Top contributor"\n  />\n</template>` },
  element: { label: 'Web Component', file: 'index.html', code: `<script type="module">\n  import 'badgecraft/element'\n</script>\n\n<badge-craft src="/award.svg" metal="gold" alt="Top contributor"\n  style="width:200px;height:200px"></badge-craft>` },
  html: { label: 'No build', file: 'index.html', code: `<script type="module"\n  src="${CDN_ELEMENT}"></script>\n\n<badge-craft src="/award.svg" metal="gold" alt="Top contributor"\n  style="width:200px;height:200px"></badge-craft>` },
} as const
type SnippetId = keyof typeof snippets

function CodeSection() {
  const [tab, setTab] = useState<SnippetId>('react')
  const [copied, setCopied] = useState(false)
  const snippet = snippets[tab]
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1600)
    return () => clearTimeout(timer)
  }, [copied])
  return (
    <section className="section container code-section" id="code" aria-labelledby="code-title">
      <div className="section-head">
        <h2 id="code-title">One component in your app</h2>
        <p>Works with React, Vue, Svelte, Angular, Astro, or no framework at all. Every badge on a page shares one WebGL context, and it falls back to flat artwork where WebGL isn't available.</p>
        <ul className="facts">
          <li><CheckIcon width={14} height={14} /> Respects reduced motion</li>
          <li><CheckIcon width={14} height={14} /> Pauses animation when off-screen</li>
          <li><CheckIcon width={14} height={14} /> Export PNGs from the command line too</li>
        </ul>
        <a className="text-link" href={`${REPO}#readme`}>Read the docs <ArrowIcon width={14} height={14} /></a>
      </div>
      <div className="code-card">
        <div className="code-card-head">
          <div className="tabs" role="tablist" aria-label="Framework">
            {(Object.keys(snippets) as SnippetId[]).map((id) => (
              <button key={id} type="button" role="tab" id={`snippet-${id}`} className="tab" aria-selected={id === tab} aria-controls="snippet-panel" onClick={() => setTab(id)}>
                <FrameworkIcon framework={id} />
                {snippets[id].label}
              </button>
            ))}
          </div>
          <button type="button" className="btn btn-ghost btn-icon" onClick={async () => setCopied(await copyText(snippet.code))} aria-label={copied ? 'Copied' : 'Copy code'}>
            {copied ? <CheckIcon /> : <CopyIcon />}
          </button>
        </div>
        <div className="code-card-install"><CodeIcon width={14} height={14} /> {tab === 'html' ? 'No install. Paste into any page.' : INSTALL}</div>
        <pre className="code" id="snippet-panel" role="tabpanel" aria-labelledby={`snippet-${tab}`} tabIndex={0}>{snippet.code}</pre>
      </div>
    </section>
  )
}

function FinalCall() {
  return (
    <section className="final container" aria-labelledby="final-title">
      <h2 id="final-title">Your artwork, crafted into a badge.</h2>
      <p>Open the Studio, drop in an SVG, and have a badge in under a minute.</p>
      <a className="btn btn-primary btn-lg" href="./studio.html">Design your badge <ArrowIcon /></a>
    </section>
  )
}

function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="container site-footer-inner">
        <span className="brand"><Logo /> badgecraft <span className="footer-version">v{version}</span></span>
        <nav aria-label="Footer">
          <a href="./studio.html">Studio</a>
          <a href="./react.html">React demo</a>
          <a href="./vue.html">Vue demo</a>
          <a href="./element.html">Web Component demo</a>
          <a href={REPO}>GitHub</a>
          <a href="https://www.npmjs.com/package/badgecraft">npm</a>
        </nav>
        <span className="footer-note">MIT licensed</span>
      </div>
    </footer>
  )
}
