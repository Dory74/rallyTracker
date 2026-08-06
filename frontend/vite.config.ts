import { defineConfig, loadEnv } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const diaryEntriesPath = resolve(process.cwd(), 'src/assets/diary_entries.json')
const diaryImagesDir = resolve(process.cwd(), 'public/diary-images')

const ALLOWED_IMAGE_TYPES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
}
const MAX_IMAGE_BYTES = 15 * 1024 * 1024
const MAX_IMAGES_PER_ENTRY = 8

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

function sanitiseForFilename(value) {
  return String(value).replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'x'
}

function validateImageUploadRequest(payload) {
  if (!payload || typeof payload !== 'object') {
    return 'Request body must be a JSON object.'
  }
  if (!Number.isInteger(payload.entryId) || payload.entryId < 1) {
    return 'entryId must be a positive whole number.'
  }
  if (typeof payload.locationDate !== 'string' || !payload.locationDate) {
    return 'locationDate must be a non-empty string.'
  }
  if (typeof payload.locationTime !== 'string' || !payload.locationTime) {
    return 'locationTime must be a non-empty string.'
  }
  if (!Array.isArray(payload.images) || payload.images.length === 0) {
    return 'images must be a non-empty array.'
  }
  if (payload.images.length > MAX_IMAGES_PER_ENTRY) {
    return `Too many images: ${payload.images.length} sent, max is ${MAX_IMAGES_PER_ENTRY} per entry.`
  }
  for (const [index, image] of payload.images.entries()) {
    if (!image || typeof image !== 'object') {
      return `Image ${index + 1} is not a valid object.`
    }
    if (!ALLOWED_IMAGE_TYPES[image.mimeType]) {
      return `Image ${index + 1} ("${image.filename || 'unnamed'}") has unsupported type "${image.mimeType}". Allowed: ${Object.keys(ALLOWED_IMAGE_TYPES).join(', ')}.`
    }
    if (typeof image.data !== 'string' || !image.data) {
      return `Image ${index + 1} ("${image.filename || 'unnamed'}") is missing base64 data.`
    }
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

      server.middlewares.use('/api/diary-entry-images', async (req, res) => {
        if (req.method !== 'POST') {
          sendJson(res, 405, { error: 'Method not allowed.' })
          return
        }

        const savedFiles = []

        try {
          const body = await readRequestBody(req)
          const payload = JSON.parse(body)

          const validationError = validateImageUploadRequest(payload)
          if (validationError) {
            sendJson(res, 400, { error: validationError })
            return
          }

          await mkdir(diaryImagesDir, { recursive: true })

          const datePart = sanitiseForFilename(payload.locationDate)
          const timePart = sanitiseForFilename(payload.locationTime)

          for (const [index, image] of payload.images.entries()) {
            const subId = index + 1
            const extension = ALLOWED_IMAGE_TYPES[image.mimeType]
            const filename = `${payload.entryId}_${datePart}_${timePart}_${subId}.${extension}`

            let buffer
            try {
              buffer = Buffer.from(image.data, 'base64')
            } catch (decodeError) {
              sendJson(res, 400, {
                error: `Image ${subId} ("${image.filename || 'unnamed'}") could not be decoded as base64: ${decodeError.message}`,
                savedFiles,
              })
              return
            }

            if (buffer.length === 0) {
              sendJson(res, 400, {
                error: `Image ${subId} ("${image.filename || 'unnamed'}") is empty after decoding.`,
                savedFiles,
              })
              return
            }

            if (buffer.length > MAX_IMAGE_BYTES) {
              sendJson(res, 400, {
                error: `Image ${subId} ("${image.filename || 'unnamed'}") is ${(buffer.length / (1024 * 1024)).toFixed(1)}MB, over the ${MAX_IMAGE_BYTES / (1024 * 1024)}MB limit.`,
                savedFiles,
              })
              return
            }

            try {
              await writeFile(resolve(diaryImagesDir, filename), buffer)
            } catch (writeError) {
              sendJson(res, 500, {
                error: `Failed to write "${filename}" to disk: ${writeError.message}`,
                savedFiles,
              })
              return
            }

            savedFiles.push(`/diary-images/${filename}`)
          }

          sendJson(res, 201, { images: savedFiles })
        } catch (error) {
          sendJson(res, 500, {
            error: error.message || 'Failed to save diary entry images.',
            savedFiles,
          })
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
