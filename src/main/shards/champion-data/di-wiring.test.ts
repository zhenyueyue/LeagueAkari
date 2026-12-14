import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * window-manager -> augment-advisor -> champion-data is an import cycle. In the bundled main
 * process, champion-data can be evaluated before WindowManagerMain exists, so the emitted
 * design:paramtypes entry for the window manager parameter becomes Object and AkariManager passes
 * undefined ("Cannot read properties of undefined (reading 'secondaryWindow')" at startup).
 * Declaring the dependency by id with @Dep does not depend on the class being initialized.
 * The full shard graph cannot be imported under vitest (yaml/asset imports), so this checks the
 * source wiring; the built bundle is checked separately.
 */
describe('ChampionDataMain dependency wiring', () => {
  const source = readFileSync(path.join(__dirname, 'index.ts'), 'utf8')

  it('declares the window manager constructor dependency by id', () => {
    const ctor = source.slice(source.indexOf('  constructor('))
    const params = ctor.slice(0, ctor.indexOf(') {'))

    expect(params).toMatch(
      /@Dep\(\s*(WINDOW_MANAGER_MAIN_NAMESPACE|['"]window-manager-main['"])\s*\)\s*windowManager:\s*WindowManagerMain/
    )
  })

  it('window-manager does not construct-depend on augment-advisor (no init cycle)', () => {
    // window-manager-main -> augment-advisor-main -> champion-data-main -> window-manager-main
    // made AkariManager throw "Circular dependency detected". The overlay window only reads the
    // advisor at runtime, so window-manager resolves it lazily through the manager instead.
    const wm = readFileSync(path.join(__dirname, '..', 'window-manager', 'index.ts'), 'utf8')
    const ctor = wm.slice(wm.indexOf('  constructor('))
    const params = ctor.slice(0, ctor.indexOf(') {'))

    expect(params).not.toMatch(/AugmentAdvisorMain/)
    expect(wm).not.toMatch(/^import \{[^}]*\bAugmentAdvisorMain\b[^}]*\} from '\.\.\/augment-advisor'/m)
    expect(wm).toMatch(/get augmentAdvisor\(\)/)
  })

  it('does not import WindowManagerMain as a runtime value', () => {
    expect(source).not.toMatch(/^import \{[^}]*\bWindowManagerMain\b[^}]*\} from '\.\.\/window-manager'/m)
  })
})
