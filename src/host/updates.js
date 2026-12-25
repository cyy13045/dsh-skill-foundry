import { AppError } from './errors.js'

export class FoundryUpdates {
  constructor({ library, store, github } = {}) {
    this.library = library
    this.store = store
    this.github = github
  }

  async _storeSource(source) {
    const config = await this.store.getConfig()
    if (!config.url || config.url !== source.storeUrl) {
      throw new AppError('STORE_SOURCE_MISMATCH', 'This skill came from a different store address. Configure that store to check for updates.', { status: 409 })
    }
  }

  async check({ id } = {}, signal) {
    const state = await this.library.getSourceState(id)
    const source = state.source
    if (!source) throw new AppError('NO_SOURCE', 'This skill has no recorded import source to check for updates.', { status: 409 })
    const base = { id, source, currentHash: state.currentHash, snapshotHash: state.snapshotHash, locallyModified: state.locallyModified }
    if (source.type === 'store') {
      await this._storeSource(source)
      const detail = await this.store.get({ id: source.skillId }, signal)
      const latest = detail.latestVersion
      if (!latest?.version) throw new AppError('STORE_VERSION_REQUIRED', 'This store item has no published version.', { status: 409 })
      const available = latest.version !== source.version
      return { ...base, type: 'store', available, upToDate: !available, currentVersion: source.version, latestVersion: latest.version, digest: latest.digest, publishedAt: latest.publishedAt ?? null, license: detail.license ?? '' }
    }
    if (source.type === 'github') {
      const remote = await this.github.checkUpdate({ source }, signal)
      return { ...base, type: 'github', ...remote }
    }
    throw new AppError('UPDATE_SOURCE_INVALID', 'This source type does not support update checks.', { status: 422 })
  }

  async apply({ id, acknowledgeWarnings = false } = {}, signal) {
    const state = await this.library.getSourceState(id)
    const source = state.source
    if (!source) throw new AppError('NO_SOURCE', 'This skill has no recorded import source to update from.', { status: 409 })
    let bytes, remoteSource, remoteInfo
    if (source.type === 'store') {
      await this._storeSource(source)
      const downloaded = await this.store.downloadVersion({ id: source.skillId }, signal)
      if (downloaded.meta.version === source.version) throw new AppError('UPDATE_NOT_AVAILABLE', 'This skill is already at the latest published version.', { status: 409 })
      bytes = downloaded.bytes; remoteSource = downloaded.source
      remoteInfo = { latestVersion: downloaded.meta.version, digest: downloaded.meta.digest }
    } else if (source.type === 'github') {
      const downloaded = await this.github.fetchUpdatePackage({ source }, signal)
      if (downloaded.latestCommit === String(source.commit).toLowerCase()) throw new AppError('UPDATE_NOT_AVAILABLE', 'This skill is already at the latest repository commit.', { status: 409 })
      bytes = downloaded.bytes; remoteSource = downloaded.source
      remoteInfo = { latestCommit: downloaded.latestCommit }
    } else {
      throw new AppError('UPDATE_SOURCE_INVALID', 'This source type does not support updates.', { status: 422 })
    }
    if (state.locallyModified) {
      const draft = await this.library.importSkillArchive(bytes, { importedFrom: remoteSource.type, source: remoteSource })
      return { outcome: 'draft', reason: 'LOCAL_CHANGES', draft, originalId: id, source: remoteSource, ...remoteInfo }
    }
    const skill = await this.library.updateFromArchive(id, bytes, { source: remoteSource, acknowledgeWarnings })
    return { outcome: 'updated', skill, source: skill.source, ...remoteInfo }
  }
}
