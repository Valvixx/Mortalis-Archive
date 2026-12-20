<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import notes from 'mortalis:content'
import cover from './cover.jpg'
import { highlightArticle, searchNotes } from './search.js'

const route = ref(location.hash)
const navOpen = ref(false)
const dialog = ref()
const filter = ref('')
const main = ref()
const byId = new Map(notes.map(note => [note.id, note]))
const decode = value => {
  try { return decodeURIComponent(value) } catch { return value }
}
const url = (id, heading = '') => '#/note/' + id.split('/').map(encodeURIComponent).join('/') + (heading ? '?' + encodeURIComponent(heading) : '')
const target = computed(() => {
  if (!route.value.startsWith('#/note/')) return {}
  const [encodedId, option = ''] = route.value.slice(7).split('?')
  const id = decode(encodedId)
  if (!option.startsWith('hit=')) return { id, heading: decode(option) }
  const parameters = new URLSearchParams(option)
  const block = parameters.get('hit')
  const query = parameters.get('q')
  return /^\d+$/.test(block ?? '') && query ? { id, hit: { block, query } } : { id }
})
const hitUrl = (note, snippet) => url(note.id) + '?hit=' + snippet.block + '&q=' + encodeURIComponent(snippet.query)
const article = computed(() => byId.get(target.value.id))
const renderedArticle = computed(() => {
  if (!article.value) return ''
  return target.value.hit ? highlightArticle(article.value.html, target.value.hit) : article.value.html
})
const invalid = computed(() => Boolean(route.value && route.value !== '#/' && !article.value))
const intro = byId.get('Введение/Введение-Оглавление') ?? notes[0]
const categories = [...Map.groupBy(notes, note => note.folder.split('/')[0] || 'Заметки')].map(([name, entries]) => ({ name, entries }))
const descriptions = {
  Введение: 'Излом, очаги, народы и судьба Неприкаянных.',
  Государства: 'Земли, города и законы мира Mortalis.',
  Религия: 'Божества, верования и догматы.'
}
const marks = { Введение: '◇', Государства: '♜', Религия: '✧' }
const results = computed(() => searchNotes(notes, filter.value))
const position = computed(() => article.value ? notes.indexOf(article.value) : -1)
function openSearch() {
  filter.value = ''
  if (!dialog.value.open) dialog.value.showModal()
}
function openFirstResult() {
  const first = results.value[0]
  if (!first) return
  const destination = first.snippets.length ? hitUrl(first.note, first.snippets[0]) : url(first.note.id)
  dialog.value.close()
  if (route.value === destination) showTarget()
  else location.hash = destination
}
function hashChanged() { route.value = location.hash }
function keyboard(event) {
  if ((event.ctrlKey || event.metaKey) && event.code === 'KeyK') {
    event.preventDefault()
    openSearch()
  }
}
async function showTarget() {
  const activeRoute = route.value
  navOpen.value = false
  document.title = article.value ? article.value.title + ' — Mortalis' : 'Mortalis — Архив мира'
  await nextTick()
  if (target.value.hit || target.value.heading) await document.fonts.ready
  if (activeRoute !== route.value) return
  const heading = target.value.heading && document.getElementById(target.value.heading)
  const match = main.value.querySelector('.article-match, .search-target')
  const element = heading || (match?.querySelector('.article-match') ?? match)
  main.value.focus({ preventScroll: true })
  if (element && main.value.contains(element)) {
    element.scrollIntoView({ block: target.value.hit ? 'center' : 'start' })
  } else window.scrollTo(0, 0)
}
function closeResult(event) {
  dialog.value.close()
  if (event.currentTarget.hash === route.value) showTarget()
}
watch(route, showTarget)
onMounted(() => {
  addEventListener('hashchange', hashChanged)
  addEventListener('keydown', keyboard)
  if (article.value) showTarget()
})
onUnmounted(() => {
  removeEventListener('hashchange', hashChanged)
  removeEventListener('keydown', keyboard)
})
</script>

<template>
  <a class="skip" href="#main" @click.prevent="main.focus()">К содержанию</a>
  <header class="top">
    <a class="brand" href="#/">Mortalis</a>
    <div class="header-tracery" aria-hidden="true"></div>
    <div class="top-actions">
      <button class="menu" type="button" aria-controls="sidebar" :aria-expanded="navOpen" @click="navOpen = !navOpen">Разделы</button>
      <button class="search-button" type="button" @click="openSearch"><span class="lens" aria-hidden="true"></span> Поиск <kbd>Ctrl K</kbd></button>
    </div>
  </header>
  <div class="layout">
    <aside id="sidebar" class="sidebar" :class="{ open: navOpen }">
      <nav aria-label="Разделы архива">
        <a class="overview" href="#/" :aria-current="!article && !invalid ? 'page' : undefined" @click="navOpen = false"><span aria-hidden="true">⌂</span> Главная</a>
        <section v-for="group in categories" :key="group.name" class="nav-group">
          <h2>{{ group.name }}</h2>
          <a v-for="note in group.entries" :key="note.id" :href="url(note.id)" :aria-current="note === article ? 'page' : undefined" @click="navOpen = false">{{ note.title }}</a>
        </section>
      </nav>
    </aside>
    <main id="main" ref="main" tabindex="-1">
      <template v-if="!article && !invalid">
        <section class="hero">
          <div class="rose rose-backdrop" aria-hidden="true">
            <i v-for="petal in 8" :key="petal" :style="{ '--petal': petal }"></i>
          </div>
          <div class="hero-content">
            <p class="eyebrow"><span aria-hidden="true"></span> Архив мира · GURPS</p>
            <h1>Mortalis</h1>
            <p class="lead">Мир забыл своё прошлое. Излом меняет настоящее, а Неприкаянные скитаются по его землям.</p>
            <a v-if="intro" class="primary" :href="url(intro.id)">Начать чтение <span aria-hidden="true">→</span></a>
          </div>
          <div class="portrait-frame">
            <div class="portrait-inner">
              <img :src="cover" width="992" height="1424" fetchpriority="high" alt="Фигуры в багровых капюшонах перед готическим сводом">
            </div>
          </div>
        </section>
        <section class="sections">
          <div class="section-title"><h2>Разделы архива</h2><span aria-hidden="true"></span></div>
          <div class="cards">
            <a v-for="group in categories" :key="group.name" class="card" :href="url(group.entries[0].id)">
              <span class="card-mark" aria-hidden="true"><span>{{ marks[group.name] || '◇' }}</span></span>
              <h3>{{ group.name }}</h3>
              <p v-if="descriptions[group.name]">{{ descriptions[group.name] }}</p>
              <span class="card-arrow" aria-hidden="true">↗</span>
            </a>
          </div>
        </section>
      </template>
      <div v-else-if="article" class="reading">
        <article class="article">
          <div class="crumb"><a href="#/">Архив</a><template v-if="article.folder"> / {{ article.folder.replaceAll('/', ' / ') }}</template></div>
          <h1>{{ article.title }}</h1>
          <div class="prose" v-html="renderedArticle"></div>
          <nav v-if="article.related.length" class="related" aria-label="Связанные статьи">
            <h2>Связанные статьи</h2>
            <a v-for="id in article.related" :key="id" :href="url(id)">{{ byId.get(id).title }}</a>
          </nav>
          <nav class="pagination" aria-label="Соседние статьи">
            <a v-if="position > 0" :href="url(notes[position - 1].id)">← {{ notes[position - 1].title }}</a>
            <a v-if="position + 1 < notes.length" :href="url(notes[position + 1].id)">{{ notes[position + 1].title }} →</a>
          </nav>
        </article>
        <nav v-if="article.headings.length" class="toc" aria-label="Оглавление статьи">
          <h2>В этой статье</h2>
          <a v-for="heading in article.headings" :key="heading.id" :href="url(article.id, heading.id)" :class="{ nested: heading.level > 2 }">{{ heading.label }}</a>
        </nav>
      </div>
      <div v-else class="reading"><article class="article"><h1>Статья не найдена</h1><a href="#/">Вернуться в архив</a></article></div>
      <footer><span aria-hidden="true">✦</span> Mortalis <span>Архив мира</span></footer>
    </main>
  </div>
  <dialog ref="dialog" class="search-dialog" @click.self="dialog.close()">
    <div class="dialog-body">
      <form class="dialog-bar" @submit.prevent="openFirstResult">
        <input v-model="filter" autofocus type="search" aria-label="Поиск по архиву" placeholder="Поиск по архиву">
        <button type="button" aria-label="Закрыть поиск" @click="dialog.close()">×</button>
      </form>
      <div class="results">
        <div v-for="{ note, title, snippets } in results" :key="note.id" class="search-result">
          <a :href="url(note.id)" class="result-title" @click="closeResult">
            <strong><template v-for="(segment, index) in title" :key="index"><mark v-if="segment.hit">{{ segment.text }}</mark><template v-else>{{ segment.text }}</template></template></strong>
            <small v-if="note.folder">{{ note.folder }}</small>
          </a>
          <a v-for="(snippet, index) in snippets" :key="index" class="search-snippet" :href="hitUrl(note, snippet)" @click="closeResult">
            <template v-for="(segment, part) in snippet.parts" :key="part"><mark v-if="segment.hit">{{ segment.text }}</mark><template v-else>{{ segment.text }}</template></template>
            <span class="snippet-arrow" aria-hidden="true">↗</span>
          </a>
        </div>
        <p v-if="!results.length">По вашему запросу ничего не найдено.</p>
      </div>
    </div>
  </dialog>
</template>
