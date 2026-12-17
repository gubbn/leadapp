// Read Excel's cached results only. No macros or external links are executed.
import { readSheet } from 'read-excel-file/node'
import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

if (!process.argv[2]) throw Error('Pass the path to the recalculated price model.')
const file = process.argv[2]
const [rows, hardware, dashboard] = await Promise.all(
  ['Products', 'HardwareQuotes', 'Dashboard'].map(sheet => readSheet(file, sheet)),
)
const [headers, ...data] = rows
if (headers[0] !== 'Products' || headers[7] !== 'Cust Per lic x uplift cost' || headers[15] !== 'Price Check') {
  throw Error('Unexpected Products columns. Review the mapping before importing.')
}

const number = n => Number.isFinite(n) ? Number(n.toFixed(6)) : null
const text = s => typeof s === 'string' ? s.trim() : ''
const digest = s => createHash('sha256').update(s).digest('hex')
const names = data.map(row => text(row[0]))
// Only reviewed rows in this exact catalogue are available for standard sales quotes.
// A change to any product name or row order fails closed until reviewed again.
const fingerprint = digest(JSON.stringify(names))
const reviewed = fingerprint === '9b41443b332390d27fd658219ffde09c826900059244ce18ebb770e0eee39557'
const manualOnly = new Set([20, 30, 85, 88, 89, 90, 93, 100, 101, 105, 106, 107, 108, 111, 112, 113, 114, 116, 117, 122, 124, 125, 126])
const rates = { device: number(hardware[3][12]), day: number(hardware[4][12]), multiplier: number(hardware[19][6]), vat: number(dashboard[34][3]) }
// Match model exceptions by the same stable product IDs used by price revisions.
const fixedInstallation = 'f1428bf0e7e3'
const termInstallation = '7eaeb52c3620'
const extendedOffer = '456af0427dd8'
const products = []
for (const [index, row] of data.entries()) {
  const name = names[index]
  if (!name) continue
  const source = index + 2
  const id = digest(name).slice(0, 12)
  const term = number(row[3])
  const conflictingCost = row[4] === 0 && number(row[5]) > 0 && id !== fixedInstallation
  const cost = conflictingCost ? null : id === fixedInstallation ? number(row[5]) : number(row[4])
  const multiplier = number(row[6])
  const sell = number(row[7])
  // These cells contain a boolean comparison and a quantity-dependent total respectively.
  const missing = sell === null || (sell === 0 && cost > 0)
  const oneOff = term === 1 || name === 'Onboarding' || id === termInstallation
  const offer = id === extendedOffer
    ? cost === null ? null : number(cost * rates.multiplier) // I18 is an extended 36-month total.
    : number(row[8])
  const paxId = text(row[2]).match(/^https:\/\/app\.pax8\.com\/catalog\/p\/(?:[^/]+\/)?([a-f0-9-]{36})$/i)?.[1] ?? null
  products.push({
    id, name, source, cost, sell: missing ? null : sell,
    multiplier, term: oneOff ? 1 : term || 12, offer, paxId,
    bundle: text(row[14]), recommend: text(row[13]),
    checked: row[15] instanceof Date ? row[15].toISOString().slice(0, 10) : null,
    agent: reviewed && !manualOnly.has(source) && !missing,
    review: missing ? 'Check the source formula and enter a unit price.'
      : !term && !oneOff ? 'Confirm billing and term.'
      : conflictingCost ? 'Verify the unit cost against column F.'
      : '',
  })
}
if (!products.length || new Set(products.map(p => p.id)).size !== products.length ||
  Object.values(rates).includes(null) || products.some(p => p.sell === null && ![85, 113].includes(p.source))) {
  throw Error('Check duplicate names, missing prices, installation rates and VAT. Recalculate and save in Excel before importing.')
}
const output = resolve('private/quote-catalogue.json')
const dataToWrite = JSON.stringify({ rates, products }, null, 2) + '\n'
if (process.argv.includes('--check')) {
  const { readFile } = await import('node:fs/promises')
  if (await readFile(output, 'utf8') !== dataToWrite) throw Error('The workbook import differs from the saved catalogue.')
  console.log('Workbook import matches the saved catalogue.')
} else {
  await mkdir('private', { recursive: true })
  await writeFile(output, dataToWrite, { mode: 0o600 })
}
console.log(products.length, 'products,', products.filter(p => p.paxId).length, 'Pax8 links,', products.filter(p => p.agent).length, 'standard sales products')
if (!reviewed) console.warn('Names need review before sharing the standard catalogue. Fingerprint', fingerprint)
