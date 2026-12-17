import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import Module from 'node:module'
import test from 'node:test'
import ts from 'typescript'

const filename = fileURLToPath(new URL('../lib/authPolicy.ts', import.meta.url))
const policyModule = new Module(filename)
policyModule._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText, filename)
const { safeNextPath, canUseEmergencyLogin, entraPermissions, accountIdFor } = policyModule.exports
const makeId = n => '00000000-0000-0000-0000-00000000000' + n
const master = makeId(1)
const staff = makeId(2)
const oid = makeId(3)
const groups = { users: makeId(4), administrators: makeId(5) }
const claims = (sub, methods) => ({ sub, amr: methods.map(method => ({ method })) })

test('preserves an internal destination and rejects external redirects and auth loops', () => {
  assert.equal(safeNextPath('/quotes?status=issued#register'), '/quotes?status=issued#register')
  for (const value of ['https://example.org', '//example.org', '/\\example.org', '/foo\nbar', 'quotes', '/foo/..//example.org',
    '/login?next=/quotes', '/auth/callback', '/quotes/../login', null]) assert.equal(safeNextPath(value), '/')
})
test('only the designated password account can use emergency access', () => {
  assert.equal(canUseEmergencyLogin(claims(master, ['password', 'totp']), master), true)
  assert.equal(canUseEmergencyLogin(claims(staff, ['password']), master), false)
  for (const methods of [['oauth'], ['oauth', 'password'], ['recovery'], ['otp'], []]) {
    assert.equal(canUseEmergencyLogin(claims(master, methods), master), false)
  }
  assert.equal(canUseEmergencyLogin({ ...claims(master, ['password']), is_anonymous: true }, master), false)
  assert.equal(canUseEmergencyLogin(claims(master, ['password']), ''), false)
})
test('only base members and administrators enter Compass', () => {
  for (const ids of [undefined, [], ['Compass-Users'], ['Compass-Administrators'], [oid]]) {
    assert.equal(entraPermissions(ids, groups), null)
  }
  assert.equal(entraPermissions([groups.users], groups).role, 'none')
  assert.equal(entraPermissions([groups.administrators], groups).role, 'editor')
  assert.equal(entraPermissions([groups.administrators], groups).administrator, true)
})
test('administrators retain price editing in both groups and unrelated groups grant no pricing access', () => {
  assert.equal(entraPermissions([groups.users, groups.administrators], groups).role, 'editor')
  assert.deepEqual(entraPermissions([groups.users, makeId(6), makeId(7)], groups), {
    role: 'none', administrator: false, groups: [groups.users],
  })
  assert.equal(entraPermissions([groups.users], { ...groups, administrators: groups.users }), null)
})
test('identity links preserve the existing UUID without email fallback, collisions or master access', () => {
  assert.equal(accountIdFor(oid, JSON.stringify({ [oid]: staff }), master), staff)
  for (const value of [undefined, '{', '{}', JSON.stringify({ [oid]: master }), JSON.stringify({ [oid]: staff, [makeId(9)]: staff })]) {
    assert.equal(accountIdFor(oid, value, master), '')
  }
})
