import { defineConfig, loadEnv } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const diaryEntriesPath = resolve(process.cwd(), 'src/assets/diary_entries.json')

function readRequestBody(req) {
  return new Promise((resolveBody, rejectBody) => {
    let body = ''
    req.on('data', (chunk) => { body += chunk })
    req.on('end', () => resolveBody(body))
    req.on('error', rejectBody)
  })
}

function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(payload))
}

function validateDiaryEntry(entry) {
  if (!entry || typeof entry !== 'object') {
    return 'Entry must be a JSON object.'
  }
  if (!Number.isInteger(entry.id) || entry.id < 1) {
    return 'Entry id must be a positive whole number.'
  }
  if (typeof entry.locationAddress !== 'string') {
    return 'locationAddress must be a string.'
  }
  if (!Number.isFinite(entry.locationLat) || !Number.isFinite(entry.locationLng)) {
    return 'locationLat and locationLng must be numbers.'
  }
  if (typeof entry.locationDate !== 'string' || !entry.locationDate) {
    return 'locationDate must be a string.'
  }
  if (typeof entry.locationTime !== 'string' || !entry.locationTime) {
    return 'locationTime must be a string.'
  }
  if (!Array.isArray(entry.locationNotes) || !entry.locationNotes.every((note) => typeof note === 'string')) {
    return 'locationNotes must be an array of strings.'
  }
  if (!Array.isArray(entry.locationImage) || !entry.locationImage.every((image) => typeof image === 'string')) {
    return 'locationImage must be an array of strings.'
  }
  if (typeof entry.entryOwner !== 'string' || !entry.entryOwner) {
    return 'entryOwner must be a string.'
  }
  return null
}

function diaryEntryApiPlugin() {
  return {
    name: 'diary-entry-api',
    configureServer(server) {
      server.middlewares.use('/api/diary-entries', async (req, res) => {
        if (req.method !== 'POST') {
          sendJson(res, 405, { error: 'Method not allowed.' })
          return
        }

        try {
          const body = await readRequestBody(req)
          const entry = JSON.parse(body)

          const validationError = validateDiaryEntry(entry)
          if (validationError) {
            sendJson(res, 400, { error: validationError })
            return
          }

          const currentEntries = JSON.parse(await readFile(diaryEntriesPath, 'utf8'))
          if (!Array.isArray(currentEntries)) {
            sendJson(res, 500, { error: 'diary_entries.json must contain an array.' })
            return
          }

          if (currentEntries.some((currentEntry) => currentEntry.id === entry.id)) {
            sendJson(res, 409, { error: `Entry id ${entry.id} already exists.` })
            return
          }

          const nextEntries = [...currentEntries, entry]
          const nextId = Math.max(0, ...nextEntries.map((e) => Number(e.id) || 0)) + 1

          await writeFile(diaryEntriesPath, `${JSON.stringify(nextEntries, null, 2)}\n`)
          sendJson(res, 201, { entry, nextId })
        } catch (error) {
          sendJson(res, 500, { error: error.message || 'Failed to append diary entry.' })
        }
      })
    },
  }
}

function parseAllowedHosts(value) {
  if (!value) {
    return ['rally.byteme.pro']
  }

  const normalizedValue = value.trim().toLowerCase()
  if (normalizedValue === 'true' || normalizedValue === '*') {
    return true
  }

  const hosts = value
    .split(',')
    .map((host) => host.trim())
    .filter(Boolean)

  return hosts.length > 0 ? hosts : ['rally.byteme.pro']
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const parsedPort = Number.parseInt(env.LOCAL_PORT ?? '', 10)

  return {
    plugins: [tailwindcss(), diaryEntryApiPlugin()],
    server: {
      host: '0.0.0.0',
      port: Number.isInteger(parsedPort) ? parsedPort : 5173,
      strictPort: true,
      allowedHosts: parseAllowedHosts(env.ALLOWED_HOSTS),
    },
    build: {
      rollupOptions: {
        input: {
          main: 'index.html',
          create: 'create/index.html',
        },
      },
    },
  }
})
