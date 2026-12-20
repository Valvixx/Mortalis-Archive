import { readdir, readFile, lstat } from 'node:fs/promises'
import path from 'node:path'
import MarkdownIt from 'markdown-it'
import { parse } from 'yaml'

const posix = path.posix
const attachments = /\.(avif|gif|jpe?g|png|webp|pdf|mp3|ogg|mp4|webm|wav)$/i
const order = ['Введение-Оглавление', 'Излом', 'Очаги', 'Народы', 'Религия', 'Магия', 'Кто я']
const groups = ['Введение', 'Государства', 'Религия']
const compare = (a, b) => a.localeCompare(b, 'ru', { numeric: true })
const normalized = value => value.normalize('NFC').toLowerCase()
const rank = (list, value) => list.includes(value) ? list.indexOf(value) : list.length
const encodePath = value => value.split('/').map(encodeURIComponent).join('/')
const anchor = (id, heading = '') => '#/note/' + encodePath(id) + (heading ? '?' + encodeURIComponent(heading) : '')
const decode = value => {
  try { return decodeURIComponent(value) } catch { return value }
}

export function eligible(relative) {
  return relative.split('/').every(part => !part.startsWith('.') && part !== 'node_modules')
    && (/\.md$/i.test(relative) || attachments.test(relative))
}

async function walk(root, folder = '') {
  const files = []
  for (const entry of await readdir(path.join(root, folder), { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue
    const relative = folder ? folder + '/' + entry.name : entry.name
    if (entry.isDirectory()) files.push(...await walk(root, relative))
    if (entry.isFile() && eligible(relative)) files.push(relative)
  }
  return files.sort(compare)
}

function resolveTarget(target, from, files) {
  const value = decode(target).replaceAll('\\', '/')
  const clean = value.startsWith('MortalisPublic/') ? value.slice('MortalisPublic/'.length) : value
  const exact = candidate => files.find(file => normalized(file) === normalized(candidate))
  const local = posix.normalize(posix.join(posix.dirname(from), clean))
  if (clean.startsWith('MortalisPrivate/') || clean.startsWith('/')) return
  const match = exact(local) ?? exact(clean)
  if (match || clean.includes('/')) return match
  const matches = files.filter(file => normalized(posix.basename(file)) === normalized(clean))
  if (matches.length === 1) return matches[0]
}

function splitHeading(value) {
  const index = value.indexOf('#')
  return index < 0 ? [value, ''] : [value.slice(0, index), decode(value.slice(index + 1))]
}

export async function buildContent(root) {
  const files = await walk(root)
  const images = files.filter(file => attachments.test(file))
  const notes = []
  for (const file of files.filter(file => /\.md$/i.test(file))) {
    const source = (await readFile(path.join(root, file), 'utf8')).replace(/^\uFEFF/, '')
    const front = source.match(/^---\s*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/)
    const properties = front ? parse(front[1]) : {}
    if (properties?.publish === false || properties?.draft === true) continue
    const id = file.slice(0, -3)
    const name = posix.basename(id)
    notes.push({
      file, id, name,
      title: typeof properties?.title === 'string' ? properties.title : name === order[0] ? 'О мире Mortalis' : name,
      folder: posix.dirname(file) === '.' ? '' : posix.dirname(file),
      body: front ? source.slice(front[0].length) : source,
      headings: [], related: []
    })
  }
  const noteFiles = notes.map(note => note.file)
  const byFile = new Map(notes.map(note => [note.file, note]))
  const used = new Set()
  const md = new MarkdownIt({ html: false, linkify: true, typographer: false })
  const escape = md.utils.escapeHtml
  const assetUrl = file => {
    used.add(file)
    return './media/' + encodePath(file)
  }
  const noteUrl = (target, heading, note) => {
    const file = target ? resolveTarget(/\.md$/i.test(target) ? target : target + '.md', note.file, noteFiles) : note.file
    if (!file) return
    const linked = byFile.get(file)
    if (linked !== note && !note.related.includes(linked.id)) note.related.push(linked.id)
    return anchor(linked.id, heading)
  }
  md.inline.ruler.before('link', 'obsidian', (state, silent) => {
    const match = /^(!?)\[\[([^\]\r\n]+)\]\]/.exec(state.src.slice(state.pos, state.posMax))
    if (!match) return false
    if (!silent) state.push('obsidian', '', 0).meta = { embed: Boolean(match[1]), raw: match[2] }
    state.pos += match[0].length
    return true
  })
  md.renderer.rules.obsidian = (tokens, index, options, note) => {
    const { embed, raw } = tokens[index].meta
    const [target, alias] = raw.split('|')
    const [file, heading] = splitHeading(target.trim())
    const label = alias || heading || posix.basename(file, '.md')
    const media = resolveTarget(file, note.file, images)
    if (embed && media && /\.(avif|gif|jpe?g|png|webp)$/i.test(media)) {
      const width = /^\d{1,4}$/.test(alias ?? '') ? ' width="' + Number(alias) + '"' : ''
      return '<img loading="lazy" src="' + assetUrl(media) + '" alt="' + escape(width ? '' : label) + '"' + width + '>'
    }
    const url = media ? assetUrl(media) : noteUrl(file, heading, note)
    return url ? '<a href="' + escape(url) + '">' + escape(label) + '</a>' : '<span class="unresolved">' + escape(label) + '</span>'
  }
  // Recognize a bare line break without enabling arbitrary HTML in notes.
  md.inline.ruler.before('html_inline', 'obsidian_break', (state, silent) => {
    const tag = /^<br[ \t]*\/?>/i.exec(state.src.slice(state.pos, state.posMax))
    if (!tag) return false
    if (!silent) state.push('obsidian_break', 'br', 0)
    state.pos += tag[0].length
    return true
  })
  md.renderer.rules.obsidian_break = () => '<br>'
  md.renderer.rules.cell_separator = () => '<span class="cell-separator" aria-hidden="true"></span>'
  md.renderer.rules.table_open = (tokens, index, options, note) =>
    '<div class="table-region" role="region" aria-label="Таблица: ' +
    escape(note.headings.at(-1)?.label || note.title) + '" tabindex="0"><table>\n'
  md.renderer.rules.table_close = () => '</table></div>\n'
  md.renderer.rules.search_block = (tokens, index, options, note, renderer) => {
    const token = tokens[index]
    return '<span class="search-block" data-block="' + token.meta.block + '">' +
      renderer.renderInline(token.children, options, note) + '</span>'
  }

  const originalImage = md.renderer.rules.image
  md.renderer.rules.image = (tokens, index, options, note, renderer) => {
    const token = tokens[index]
    const src = token.attrGet('src')
    if (!/^https?:\/\//i.test(src)) {
      const file = resolveTarget(src, note.file, images)
      if (!file) return '<span class="unresolved">' + escape(token.content) + '</span>'
      token.attrSet('src', assetUrl(file))
    }
    token.attrSet('loading', 'lazy')
    return originalImage(tokens, index, options, note, renderer)
  }
  md.renderer.rules.link_open = (tokens, index, options, note, renderer) => {
    const token = tokens[index]
    const href = token.attrGet('href')
    if (/^(https?:\/\/|mailto:)/i.test(href)) return renderer.renderToken(tokens, index, options)
    const [target, heading] = splitHeading(href)
    const file = resolveTarget(target, note.file, images)
    const url = file ? assetUrl(file) : noteUrl(target, heading, note)
    if (url) token.attrSet('href', url)
    else token.attrs = [['class', 'unresolved'], ['aria-disabled', 'true']]
    return renderer.renderToken(tokens, index, options)
  }
  md.renderer.rules.heading_open = (tokens, index, options, note, renderer) => {
    const token = tokens[index]
    const inline = tokens[index + 1]
    const label = inline.children.map(child => child.type === 'obsidian' ? child.meta.raw.split('|').at(-1) : child.content).join('')
    const id = note.headings.some(item => item.label === label) ? label + '-' + index : label
    note.headings.push({ id, label, level: Number(token.tag.slice(1)) })
    token.attrSet('id', id)
    return renderer.renderToken(tokens, index, options)
  }
  function searchableText(token) {
    if (token.type === 'obsidian') {
      const [target, alias] = token.meta.raw.split('|')
      return token.meta.embed ? '' : alias || posix.basename(target.split('#')[0])
    }
    if (['softbreak', 'hardbreak', 'obsidian_break', 'cell_separator'].includes(token.type)) return ' '
    return token.content
  }

  for (const note of notes) {
    const tokens = md.parse(note.body, {})
    note.search = []
    for (const [index, token] of tokens.entries()) {
      if (token.type !== 'inline') continue
      const parent = tokens[index - 1]
      if (parent.type === 'td_open' || parent.type === 'th_open') {
        const children = token.children
        for (let child = children.length - 2; child > 0; child--) {
          if (children[child - 1].type === 'obsidian_break' &&
              children[child].type === 'text' && children[child].content.trim() === '---' &&
              children[child + 1].type === 'obsidian_break') {
            children[child].type = 'cell_separator'
            children.splice(child + 1, 1)
            children.splice(child - 1, 1)
          }
        }
      }
      const text = token.children.map(searchableText).join('').replace(/\s+/gu, ' ').trim()
      if (!text) continue
      const block = note.search.length
      note.search.push({ block, text })
      token.type = 'search_block'
      token.meta = { block }
    }
    note.html = md.renderer.render(tokens, md.options, note)
    delete note.body
    delete note.file
    delete note.name
  }
  notes.sort((a, b) => {
    const group = rank(groups, a.folder.split('/')[0]) - rank(groups, b.folder.split('/')[0])
    return group || (a.folder === 'Введение' && b.folder === 'Введение' ? rank(order, posix.basename(a.id)) - rank(order, posix.basename(b.id)) : 0) || compare(a.id, b.id)
  })
  return { notes, used }
}

export async function readAttachment(root, file) {
  const pieces = file.split('/')
  let location = root
  for (const piece of pieces) {
    location = path.join(location, piece)
    if ((await lstat(location)).isSymbolicLink()) throw new Error('Вложения через символические ссылки запрещены')
  }
  return readFile(location)
}
