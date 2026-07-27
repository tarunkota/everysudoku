import { copyFile, mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const serverEntry = `export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    const assetResponse = await env.ASSETS.fetch(request)
    if (assetResponse.status !== 404 || url.pathname.includes('.')) return assetResponse
    const indexUrl = new URL('/', request.url)
    indexUrl.search = url.search
    return env.ASSETS.fetch(new Request(indexUrl, request))
  },
}
`

await mkdir(resolve('dist/server'), { recursive: true })
await mkdir(resolve('dist/.openai'), { recursive: true })
await writeFile(resolve('dist/server/index.js'), serverEntry)
await copyFile(resolve('.openai/hosting.json'), resolve('dist/.openai/hosting.json'))
