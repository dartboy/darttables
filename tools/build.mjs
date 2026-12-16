import { build } from 'vite'
import { readFile, writeFile, readdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
await build()
const files = (await readdir('dist', { recursive: true, withFileTypes: true }))
  .filter((e) => e.isFile() && e.name !== '_headers')
  .map((e) => './' + e.parentPath.replace(/^dist\/?/, '').replace(/(.+)/, '$1/') + e.name)
const hash = createHash('sha256')
for (const f of files) hash.update(f).update(await readFile('dist/' + f))
const version = 'tables-' + hash.digest('hex').slice(0, 20)
await writeFile(
  'dist/sw.js',
  `const version=${JSON.stringify(version)},files=${JSON.stringify(files)}
self.addEventListener('install',event=>event.waitUntil(caches.open(version).then(cache=>cache.addAll(files))))
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const key of await caches.keys())if(key.startsWith('tables-')&&key!==version)await caches.delete(key)
 await self.clients.claim()
})()))
self.addEventListener('fetch',event=>{
 const u=new URL(event.request.url)
 if(u.origin!==location.origin||event.request.method!=='GET')return
 u.hash=""
 const request=u.href===self.registration.scope?'./index.html':event.request
 event.respondWith(caches.open(version).then(async cache=>(await cache.match(request))||Response.error()))
})`,
)
