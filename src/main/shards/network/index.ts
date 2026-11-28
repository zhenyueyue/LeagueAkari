import { IAkariShardInitDispose, Shard } from '@shared/akari-shard'
import type { CreateAxiosDefaults } from 'axios'
import { type Session, app, session } from 'electron'
import { z } from 'zod'

import { type AkariLogger, LoggerFactoryMain } from '../logger-factory'
import { MobxUtilsMain } from '../mobx-utils'
import { SettingFactoryMain } from '../setting-factory'
import type { SetterSettingService } from '../setting-factory/setter-setting-service'
import { type NetworkAxiosFetchOptions, createNetworkAxiosClient } from './axios-client'
import {
  NETWORK_MAIN_NAMESPACE,
  NETWORK_SESSION_PARTITION,
  type NetworkMainContext
} from './context'
import { NetworkProxyController } from './proxy-controller'
import { NetworkSettings } from './state'

@Shard(NetworkMain.id)
export class NetworkMain implements IAkariShardInitDispose {
  static id = NETWORK_MAIN_NAMESPACE

  public readonly settings = new NetworkSettings()
  private readonly _settingService: SetterSettingService<NetworkSettings>
  private readonly _logger: AkariLogger
  private readonly _context: NetworkMainContext
  private readonly _proxyController: NetworkProxyController
  private readonly _directSession = session.fromPartition('arammeta-direct', { cache: false })
  private _directProxyReady: Promise<void> | null = null
  private readonly _onSessionCreated = (electronSession: Session) => {
    // The arammeta direct session must stay on mode "direct". Applying the app
    // proxy here sends cdn.jsdelivr.net through a client that rejects it.
    if (electronSession === this._directSession) return
    this._proxyController.addSession(electronSession)
  }

  constructor(
    settingFactory: SettingFactoryMain,
    loggerFactory: LoggerFactoryMain,
    private readonly _mobxUtils: MobxUtilsMain
  ) {
    this._logger = loggerFactory.create(NetworkMain.id)
    this._settingService = settingFactory.register(
      NetworkMain.id,
      {
        httpProxy: {
          default: this.settings.httpProxy,
          schema: z.object({
            strategy: z.enum(['fixed-servers', 'system', 'direct']),
            port: z.number(),
            host: z.string()
          })
        }
      },
      this.settings
    )
    this._context = {
      namespace: NetworkMain.id,
      settings: this.settings,
      logger: this._logger,
      mobxUtils: this._mobxUtils,
      electronSession: session.fromPartition(NETWORK_SESSION_PARTITION, { cache: false })
    }
    this._proxyController = new NetworkProxyController(this._context)
  }

  createAxiosClient(
    defaults: CreateAxiosDefaults = {},
    fetchOptions: NetworkAxiosFetchOptions = {}
  ) {
    return createNetworkAxiosClient(
      this._context.electronSession,
      () => this._proxyController.waitUntilConfigured(),
      defaults,
      fetchOptions
    )
  }

  /**
   * A session locked to `mode: 'direct'`. Electron will not apply the in-app proxy,
   * the OS proxy, or HTTPS_PROXY. arammeta.com is reachable from mainland China on
   * a direct connection and fails when that traffic is sent through a local proxy.
   */
  createDirectAxiosClient(
    defaults: CreateAxiosDefaults = {},
    fetchOptions: NetworkAxiosFetchOptions = {}
  ) {
    return createNetworkAxiosClient(
      this._directSession,
      () => this._ensureDirectProxy(),
      defaults,
      fetchOptions
    )
  }

  private _ensureDirectProxy() {
    this._directProxyReady ??= this._directSession
      .setProxy({ mode: 'direct' })
      .then(() => undefined)
    return this._directProxyReady
  }

  resolveProxy(url: string) {
    return this._context.electronSession.resolveProxy(url)
  }

  async onInit() {
    await this._settingService.applyToState()
    this._mobxUtils.propSync(NetworkMain.id, 'settings', this.settings, ['httpProxy'])
    app.on('session-created', this._onSessionCreated)
    this._proxyController.addSession(session.defaultSession)
    this._proxyController.start()
  }

  async onDispose() {
    app.off('session-created', this._onSessionCreated)
    this._proxyController.dispose()
    try {
      await this._context.electronSession.closeAllConnections()
      await this._directSession.closeAllConnections()
    } catch (error) {
      this._logger.warn('Failed to close network connections during disposal', error)
    }
  }
}
