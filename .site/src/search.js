const tokenize = /\S+/gu

function literalPattern(terms) {
  return new RegExp(terms.map(term => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'giu')
}

function highlight(text, pattern) {
  const segments = []
  let end = 0
  for (const match of text.matchAll(pattern)) {
    if (match.index > end) segments.push({ text: text.slice(end, match.index) })
    segments.push({ text: match[0], hit: true })
    end = match.index + match[0].length
  }
  if (end < text.length) segments.push({ text: text.slice(end) })
  return segments
}

function queryTerms(query) {
  return [...new Set((query.toLowerCase().match(tokenize) ?? []))].sort((a, b) => b.length - a.length)
}

function excerpts(paragraphs, terms, pattern) {
  const remaining = new Set(terms)
  const snippets = []
  const blocks = paragraphs.map(({ block, text }, index) => {
    const short = [...text.matchAll(tokenize)].length < 5
    const next = paragraphs[index + 1]
    return { block, text, context: short && next ? text + ' — ' + next.text : text, short }
  }).sort((a, b) => Number(a.short) - Number(b.short))
  for (const { block, text, context } of blocks) {
    if (!text.match(pattern)) continue
    const words = [...context.matchAll(tokenize)]
    for (const [index, word] of words.entries()) {
      if (word.index >= text.length) break
      const matched = [...remaining].filter(term => word[0].toLowerCase().includes(term))
      if (!matched.length) continue
      const first = Math.max(0, index - 4)
      const last = Math.min(words.length - 1, index + 4)
      const start = words[first].index
      const end = words[last].index + words[last][0].length
      const selection = context.slice(start, end)
      for (const term of remaining) {
        if (text.slice(start, end).toLowerCase().includes(term)) remaining.delete(term)
      }
      snippets.push({ block, query: matched.join(' '), parts: highlight((first ? '… ' : '') + selection + (last < words.length - 1 ? ' …' : ''), pattern) })
      if (snippets.length === 3 || remaining.size === 0) return snippets
    }
  }
  return snippets
}

export function searchNotes(notes, query) {
  const terms = queryTerms(query)
  if (!terms.length) return notes.map(note => ({ note, title: [{ text: note.title }], snippets: [] }))
  const pattern = literalPattern(terms)
  return notes.flatMap(note => {
    const title = note.title.toLowerCase()
    const body = note.search.map(block => block.text).join(' ').toLowerCase()
    const folder = note.folder.toLowerCase()
    if (!terms.every(term => title.includes(term) || body.includes(term) || folder.includes(term))) return []
    return [{
      note,
      rank: terms.reduce((score, term) => score + (title.includes(term) ? 2 : 0) + (body.includes(term) ? 1 : 0), 0),
      title: highlight(note.title, pattern),
      snippets: excerpts(note.search, terms, pattern)
    }]
  }).sort((a, b) => b.rank - a.rank)
}

export function highlightArticle(html, hit) {
  const terms = queryTerms(hit.query)
  if (!terms.length) return html
  const document = new DOMParser().parseFromString(html, 'text/html')
  const block = document.querySelector('[data-block="' + hit.block + '"]')
  if (!block) return html
  block.classList.add('search-target')
  const nodes = []
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
  let text = ''
  while (walker.nextNode()) {
    const node = walker.currentNode
    if (node.nodeType === Node.TEXT_NODE) {
      nodes.push({ node, start: text.length })
      text += node.data
    } else if (node.tagName === 'BR' || node.classList.contains('cell-separator')) text += ' '
  }
  const matches = [...text.matchAll(literalPattern(terms))]
  for (const { node, start } of nodes) {
    const end = start + node.length
    const fragment = document.createDocumentFragment()
    let last = 0
    for (const match of matches) {
      const left = Math.max(start, match.index) - start
      const right = Math.min(end, match.index + match[0].length) - start
      if (left >= right) continue
      fragment.append(node.data.slice(last, left))
      const marker = document.createElement('mark')
      marker.className = 'article-match'
      marker.textContent = node.data.slice(left, right)
      fragment.append(marker)
      last = right
    }
    if (last > 0) {
      fragment.append(node.data.slice(last))
      node.replaceWith(fragment)
    }
  }
  return document.body.innerHTML
}