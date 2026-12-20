import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { defineConfig, searchForWorkspaceRoot } from 'vite'
import vue from '@vitejs/plugin-vue'
import { buildContent, eligible, readAttachment } from './content.mjs'

const site = fileURLToPath(new URL('.', import.meta.url))
const content = path.resolve(site, '..')
const moduleId = '\0mortalis:content'
const json = result => 'export default ' + JSON.stringify(result.notes)
const mime = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.avif': 'image/avif', '.pdf': 'application/pdf', '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.webm': 'video/webm', '.mp4': 'video/mp4'
}

function archive() {
  let snapshot
  const get = () => snapshot ??= buildContent(content)
  return {
    name: 'mortalis-archive',
    resolveId(id) { if (id === 'mortalis:content') return moduleId },
    async load(id) { if (id === moduleId) return json(await get()) },
    async generateBundle() {
      const { used } = await get()
      for (const file of used) this.emitFile({
        type: 'asset', fileName: 'media/' + file, source: await readAttachment(content, file)
      })
    },
    configureServer(server) {
      // Watch the public tree while Vite serves only the application root.
      server.watcher.add(content)
      server.watcher.on('all', (event, file) => {
        if (!['add', 'change', 'unlink'].includes(event)) return
        const local = path.relative(content, file).split(path.sep).join('/')
        if (local.startsWith('../') || !eligible(local)) return
        snapshot = undefined
        const module = server.moduleGraph.getModuleById(moduleId)
        if (module) server.moduleGraph.invalidateModule(module)
        server.ws.send({ type: 'full-reload' })
      })
      server.middlewares.use(async (request, response, next) => {
        if (!request.url?.startsWith('/media/')) return next()
        try {
          const file = decodeURIComponent(request.url.slice(7).split('?')[0])
          if ((await get()).used.has(file)) {
            const bytes = await readAttachment(content, file)
            response.setHeader('Content-Type', mime[path.extname(file).toLowerCase()])
            response.end(bytes)
            return
          }
          response.statusCode = 404
          response.end()
        } catch (error) { next(error) }
      })
    }
  }
}

export default defineConfig({
  root: site,
  base: './',
  publicDir: false,
  plugins: [vue(), archive()],
  server: {
    host: '127.0.0.1',
    fs: {
      allow: [site, path.join(content, 'node_modules'), searchForWorkspaceRoot(site) + '/node_modules'],
      deny: ['**/.git/**', '**/.obsidian/**', '**/.env*', '**/*.{pem,crt,md}']
    }
  },
  build: { outDir: path.join(site, 'dist') }
})
