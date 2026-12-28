import test from 'node:test'
import assert from 'node:assert/strict'
import {createLocalJWKSet, exportJWK, generateKeyPair, SignJWT} from 'jose'
import {createHash,generateKeyPairSync,sign} from 'node:crypto'
import {testQuotes} from '../lib/hqTestQuotes.ts'

const [tenant, api, client, oid] = [1,2,3,4].map(i => '00000000-0000-4000-8000-' + String(i).padStart(12,'0'))
const key = await generateKeyPair('RS256')
const verify = createLocalJWKSet({ keys: [{...await exportJWK(key.publicKey), kid:'test'}] })
const readerKey = generateKeyPairSync('rsa', {modulusLength:2048})
const pin = {tenantHash:createHash('sha256').update(tenant).digest('hex'),publicKey:readerKey.publicKey}
function proof(auth) {
  const hash = createHash('sha256').update(auth).digest('base64url')
  return sign('sha256',Buffer.from(['hq-compass-test-v1',tenant,api,client,hash].join(':')),readerKey.privateKey).toString('base64url')
}
const origin = 'https://example.invalid/api/hq/v1/quotes'
const now = Math.floor(Date.now()/1000)
async function token(changes={}, version=2, privateKey=key.privateKey) {
  const app = version === 2 ?
    {ver:'2.0',iss:'https://login.microsoftonline.com/'+tenant+'/v2.0',aud:api,azp:client,azpacr:'2'} :
    {ver:'1.0',iss:'https://sts.windows.net/'+tenant+'/',aud:'api://'+api,appid:client,appidacr:'2'}
  return new SignJWT({...app, tid:tenant, sub:oid, oid, roles:['HQ.Quotes.Read'],
    iat: now, nbf:now, exp:now+120, ...changes}).setProtectedHeader({alg:'RS256',kid:'test'}).sign(privateKey)
}
async function run(auth,method='GET',query='',binding=pin) {
  return testQuotes(new Request(origin+query,{method,headers:auth?{authorization:'Bearer '+auth,'X-HQ-Registration':proof(auth)}:{}}),binding,verify,0)
}
test('dedicated app-only certificate token returns just the fictional pilot',async()=>{
  for (const v of [1,2]) {
    const response=await run(await token({},v))
    assert.equal(response.status,200)
    assert.equal(response.headers.get('cache-control'),'private, no-store')
    const s=await response.json()
    assert.equal(s.environment,'fictional')
    assert.equal(s.complete,true)
    assert.deepEqual(s.quotes.map(q=>q.id),['test-q01'])
    assert.equal(s.nextCursor,null)
    assert.doesNotMatch(JSON.stringify(s),/price|margin|notes|@|email|profit|address|password|cost|bearer/i)
  }
})
test('deny unassigned readers, staff, wrong audience, secret clients and expired or untrusted tokens',async()=>{
  for(const changes of [{roles:[]},{roles:['other']},{scp:'user'},{sub:'user'},{idtyp:'user'},{azpacr:'1'},
    {aud:oid},{azp:oid},{iss:'invalid'},{tid:oid},{exp:now-5},{nbf:now+100}]) {
    const r=await run(await token(changes))
    assert.ok([401,403].includes(r.status))
    assert.equal(await r.text(),'')
  }
  assert.equal((await run(await token({},2,(await generateKeyPair('RS256')).privateKey))).status,401)
  assert.equal((await run(null)).status,401)
})
test('no alternate company, field, page, write or revoked access',async()=>{
  const auth=await token()
  for (const q of ['?company=internal','?fields=price','?cursor=2']) assert.equal((await run(auth,'GET',q)).status,400)
  for (const method of ['PUT','PATCH','DELETE','POST','HEAD']) assert.equal((await run(auth,method)).status,405)
  assert.equal((await run(auth,'GET','',{...pin,tenantHash:'unassigned'})).status,403)
  assert.equal((await testQuotes(new Request(origin,{headers:{authorization:'Bearer '+auth}}),pin,verify,0)).status,401)
  const other=proof(await token({exp:now+400}))
  assert.equal((await testQuotes(new Request(origin,{headers:{authorization:'Bearer '+auth,'X-HQ-Registration':other}}),pin,verify,0)).status,403)
  const request=new Request(origin,{headers:{authorization:'Bearer '+auth}})
  assert.equal((await testQuotes(request,pin,verify,Date.parse('2027-01-28'))).status,503)
  process.env.COMPASS_HQ_TEST_DISABLED='1'
  try {assert.equal((await run(auth)).status,503)} finally {delete process.env.COMPASS_HQ_TEST_DISABLED}
})
