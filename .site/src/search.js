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

function excerpts(paragraphs, terms, pattern) {
  const remaining = new Set(terms)
  const snippets = []
  const blocks = paragraphs.map((text, index) => {
    const short = [...text.matchAll(tokenize)].length < 5
    const next = paragraphs[index + 1]
    return { text: short && next ? text + ' — ' + next : text, short }
  }).sort((a, b) => Number(a.short) - Number(b.short))
  for (const { text } of blocks) {
    if (!text.match(pattern)) continue
    const words = [...text.matchAll(tokenize)]
    for (const [index, word] of words.entries()) {
      if (![...remaining].some(term => word[0].toLowerCase().includes(term))) continue
      const first = Math.max(0, index - 4)
      const last = Math.min(words.length - 1, index + 4)
      const start = words[first].index
      const end = words[last].index + words[last][0].length
      const selection = text.slice(start, end)
      for (const term of remaining) {
        if (selection.toLowerCase().includes(term)) remaining.delete(term)
      }
      snippets.push(highlight((first ? '… ' : '') + selection + (last < words.length - 1 ? ' …' : ''), pattern))
      if (snippets.length === 3 || remaining.size === 0) return snippets
    }
  }
  return snippets
}

export function searchNotes(notes, query) {
  const terms = [...new Set((query.toLowerCase().match(tokenize) ?? []))].sort((a, b) => b.length - a.length)
  if (!terms.length) return notes.map(note => ({ note, title: [{ text: note.title }], snippets: [] }))
  const pattern = literalPattern(terms)
  return notes.flatMap(note => {
    const title = note.title.toLowerCase()
    const body = note.search.join(' ').toLowerCase()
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
