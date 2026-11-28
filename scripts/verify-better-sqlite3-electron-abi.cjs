const fs = require('node:fs')
const path = require('node:path')

const repoRoot = path.resolve(__dirname, '..')
const addonPath = path.join(
  repoRoot,
  'node_modules',
  'better-sqlite3',
  'build',
  'Release',
  'better_sqlite3.node'
)

function readVersion(packageName) {
  return JSON.parse(
    fs.readFileSync(path.join(repoRoot, 'node_modules', packageName, 'package.json'), 'utf8')
  ).version
}

const electronVersion = readVersion('electron')
const sqliteVersion = readVersion('better-sqlite3')
const addon = fs.readFileSync(addonPath)
const text = addon.toString('latin1')
const linksElectron = text.includes('electron.exe')
const linksNode = text.includes('node.exe')

console.log(
  JSON.stringify(
    {
      electronVersion,
      sqliteVersion,
      addonPath: path.relative(repoRoot, addonPath),
      bytes: addon.length,
      linksElectron,
      linksNode,
      hostNodeAbi: process.versions.modules,
      hostNode: process.version
    },
    null,
    2
  )
)

if (electronVersion !== '43.2.0' || sqliteVersion !== '13.0.2') {
  console.error(
    `Expected better-sqlite3 13.0.2 built for Electron 43.2.0, got better-sqlite3 ${sqliteVersion} and Electron ${electronVersion}`
  )
  process.exit(1)
}

if (!linksElectron || linksNode) {
  console.error(
    'better_sqlite3.node is not an Electron ABI build. It must link electron.exe and must not link node.exe.'
  )
  process.exit(1)
}
