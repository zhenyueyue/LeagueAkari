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

function readElectronAbi() {
  return fs
    .readFileSync(path.join(repoRoot, 'node_modules', 'electron', 'abi_version'), 'utf8')
    .trim()
}

const configPath = path.join(path.dirname(addonPath), '..', 'config.gypi')
const config = JSON.parse(fs.readFileSync(configPath, 'utf8').replace(/^#[^\n]*\n/, ''))
const variables = config.variables || {}
const electronVersion = readVersion('electron')
const sqliteVersion = readVersion('better-sqlite3')
const expectedAbi = readElectronAbi()
const addon = fs.readFileSync(addonPath)
const text = addon.toString('latin1')
const linksElectron = text.includes('electron.exe')
const linksNode = text.includes('node.exe')
const moduleAbi = String(variables.node_module_version)
const hostNodeAbi = String(process.versions.modules)

console.log(
  JSON.stringify(
    {
      electronVersion,
      sqliteVersion,
      expectedAbi,
      addonPath: path.relative(repoRoot, addonPath),
      bytes: addon.length,
      linksElectron,
      linksNode,
      moduleAbi,
      hostNodeAbi,
      hostNode: process.version,
      target: variables.target,
      runtime: variables.runtime,
      nodeHostBinary: variables.node_host_binary,
      nodedir: variables.nodedir
    },
    null,
    2
  )
)

if (String(variables.target) !== electronVersion) {
  console.error(
    `better_sqlite3.node target is ${variables.target}, expected installed Electron ${electronVersion} (better-sqlite3 ${sqliteVersion})`
  )
  process.exit(1)
}

if (moduleAbi !== expectedAbi || moduleAbi === hostNodeAbi) {
  console.error(
    `better_sqlite3.node ABI ${moduleAbi} does not match Electron ${electronVersion} ABI ${expectedAbi} (host Node ABI ${hostNodeAbi})`
  )
  process.exit(1)
}

if (!String(variables.nodedir || '').includes(electronVersion) || variables.runtime !== 'electron') {
  console.error(`node-gyp config did not use the Electron ${electronVersion} headers`)
  process.exit(1)
}

// Electron's win-x64 node.lib records its import DLL as node.exe. The
// node-gyp delay-load hook binds that import to the running Electron process,
// so a correct Electron ABI binary contains node.exe and not electron.exe.
if (linksElectron || !linksNode) {
  console.error(
    'better_sqlite3.node does not match an Electron node.lib import (expected node.exe, not electron.exe)'
  )
  process.exit(1)
}
