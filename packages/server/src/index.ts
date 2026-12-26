import * as mockhttp from 'mockttp'
import { loadOrCreateCA } from './ca.js'

const ca = await loadOrCreateCA('./data/ca')
const proxy = mockhttp.getLocal({https: {key: ca.key, cert: ca.cert}})

await proxy.forAnyRequest().thenPassThrough()
await proxy.on('request', (req) => {
  console.log(`→ ${req.id.slice(0, 8)} ${req.method} ${req.url}`)
})

await proxy.on('response', (resp) => {
  console.log(`← ${resp.id.slice(0, 8)} ${resp.statusCode}`)
})
proxy.start(8000)