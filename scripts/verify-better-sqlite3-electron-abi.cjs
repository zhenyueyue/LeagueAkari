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

const configPath = path.join(path.dirname(addonPath), '..', 'config.gypi')
const config = JSON.parse(fs.readFileSync(configPath, 'utf8').replace(/^#[^\n]*\n/, ''))
const variables = config.variables || {}
const electronVersion = readVersion('electron')
const sqliteVersion = readVersion('better-sqlite3')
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

if (electronVersion !== '43.2.0' || sqliteVersion !== '13.0.2') {
  console.error(
    `Expected better-sqlite3 13.0.2 built for Electron 43.2.0, got better-sqlite3 ${sqliteVersion} and Electron ${electronVersion}`
  )
  process.exit(1)
}

// Electron 43.2.0 headers report NODE_MODULE_VERSION 148. Node 24 is 137.
if (moduleAbi !== '148' || moduleAbi === hostNodeAbi || variables.target !== '43.2.0') {
  console.error(
    `better_sqlite3.node was not built against Electron 43.2.0 ABI 148 (module ABI ${moduleAbi}, host ABI ${hostNodeAbi}, target ${variables.target})`
  )
  process.exit(1)
}

if (!String(variables.nodedir || '').includes('43.2.0') || variables.runtime !== 'electron') {
  console.error('node-gyp config did not use the Electron 43.2.0 headers')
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
