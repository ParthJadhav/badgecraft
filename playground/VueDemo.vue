<script setup lang="ts">
import { ref } from 'vue'
import { MetallicBadge } from 'metallic-badge/vue'

const metals = ['gold', 'silver', 'rose-gold', 'copper', 'platinum', 'black-chrome'] as const
const metal = ref<(typeof metals)[number]>('gold')
const env = ref<'studio' | 'sunset' | 'neon' | 'night' | 'soft'>('studio')
const hero = ref<InstanceType<typeof MetallicBadge> & { spin: (t?: number) => void }>()
let ready = 0
const onReady = () => {
  ready++
  if (ready >= 3) (window as unknown as { __ready: boolean }).__ready = true
}
</script>

<template>
  <main>
    <header>
      <h1>Vue</h1>
      <p><code>&lt;MetallicBadge svg="./svgs/parks.svg" metal="gold" /&gt;</code></p>
      <nav>
        <a href="./index.html">Gallery</a> · <a href="./studio.html">Studio</a> · <a href="./react.html">React</a> · <a href="./vue.html">Vue</a> ·
        <a href="./element.html">Web Component</a>
      </nav>
    </header>
    <div style="display: flex; gap: 24px; align-items: center; flex-wrap: wrap">
      <MetallicBadge ref="hero" svg="./svgs/parks.svg" :metal="metal" :environment="env" :size="280" idle="float" @ready="onReady" />
      <MetallicBadge svg="./svgs/star.svg" frame="circle" :metal="metal" :environment="env" :size="200" @ready="onReady" />
      <MetallicBadge svg="./svgs/planet.svg" :metal="metal" :environment="env" :relief="{ depth: 0.06, enamelDome: 0.2 }" :size="200" @ready="onReady" />
    </div>
    <p style="display: flex; gap: 8px; flex-wrap: wrap; margin-top: 24px">
      <button v-for="m in metals" :key="m" :aria-pressed="m === metal" @click="metal = m">{{ m }}</button>
      <select v-model="env">
        <option v-for="e in ['studio', 'soft', 'sunset', 'night', 'neon']" :key="e" :value="e">{{ e }}</option>
      </select>
      <button @click="hero?.spin()">spin</button>
    </p>
  </main>
</template>
