import { useEffect, useState } from 'react'
import { formatBytes, formatDate, rpc } from './api.js'
import { FilesPanel } from './FilesPanel.jsx'
import { Icon } from './icons.jsx'
import { Markdown } from './markdown.jsx'
import { Badge, Button, IconButton, IssueList, Notice } from './primitives.jsx'
import { VersionsPanel } from './VersionsPanel.jsx'

const STATE_TONE = { active: 'success', draft: 'accent', disabled: 'neutral', readonly: 'violet', trash: 'warn' }

function OriginBadge({ t, origin }) {
  if (!origin) return null
  const key = `origin.${origin}`
  const label = t(key)
  return <Badge tone="neutral">{label === key ? origin : label}</Badge>
}

function TagEditor({ t, detail, onUpdateMeta, notify }) {
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const add = async () => {
    const tag = value.trim().toLowerCase()
    if (!tag || busy) return
    if (detail.tags.includes(tag)) { setValue(''); return }
    setBusy(true)
    try {
      await onUpdateMeta({ tags: [...detail.tags, tag] })
      setValue('')
    } catch { /* App surfaces the concrete error */ } finally { setBusy(false) }
  }
  const remove = async (tag) => {
    if (busy) return
    setBusy(true)
    try { await onUpdateMeta({ tags: detail.tags.filter((item) => item !== tag) }) }
    catch { /* App surfaces the concrete error */ } finally { setBusy(false) }
  }
  return (
    <div className="sf-tag-editor">
      <div className="sf-tag-list">
        {detail.tags.length === 0 ? <span className="sf-fineprint">{t('detail.noTags')}</span> : detail.tags.map((tag) => (
          <span className="sf-tag-chip" key={tag}>{tag}
            <button type="button" aria-label={t('detail.removeTag', { tag })} title={t('detail.removeTag', { tag })} onClick={() => remove(tag)} disabled={busy}><Icon name="x" size={11}/></button>
          </span>
        ))}
      </div>
      <div className="sf-tag-input-row">
        <input value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); add() } }} placeholder={t('detail.addTagPlaceholder')} aria-label={t('detail.addTagPlaceholder')} disabled={busy}/>
        <Button size="sm" variant="ghost" icon="plus" onClick={add} busy={busy} disabled={!value.trim()}>{t('detail.addTag')}</Button>
      </div>
    </div>
  )
}

function MetaRow({ label, children }) {
  return <div className="sf-meta-row-view"><dt>{label}</dt><dd>{children}</dd></div>
}

export function DetailView({ t, locale, detail, tab, setTab, compact, modelsAvailable, updateBusy = false, onCheckUpdate, onBack, onAskAI, onReview, onDescribe, onEdit, onPublish, onEnable, onDisable, onDelete, onPermanentDelete, onRestore, onCopy, onExport, onToggleFavorite, onUpdateMeta, onDetailChange, notify }) {
  const state = detail.state
  const readOnly = Boolean(detail.readOnly)
  const isActive = state === 'active'
  const isDraft = state === 'draft'
  const isDisabled = state === 'disabled'
  const isTrash = state === 'trash'
  const editableFiles = (isActive || isDraft) && !readOnly
  const tabs = ['overview', 'content', 'files', ...(isActive || isDisabled || isDraft ? ['versions'] : [])]
  const activeTab = tabs.includes(tab) ? tab : 'overview'
  const noticeKey = isTrash ? 'detail.trashNotice' : readOnly ? 'detail.readonlyNotice' : isDraft ? 'detail.draftNotice' : isDisabled ? 'detail.disabledNotice' : 'detail.activeNotice'
  const noticeIcon = isTrash ? 'archive' : readOnly ? 'lock' : isDraft ? 'edit' : isDisabled ? 'pause' : 'checkCircle'
  const noticeTone = isTrash ? 'warn' : isDraft ? 'accent' : 'neutral'
  const [tagBusy, setTagBusy] = useState(false)

  return (
    <div className="sf-detail">
      {compact ? <button type="button" className="sf-back-btn" onClick={onBack}><Icon name="arrowLeft" size={16}/>{t('detail.back')}</button> : null}
      <header className="sf-detail-head">
        <div className="sf-detail-title">
          <div className="sf-detail-badges">
            <Badge tone={STATE_TONE[state] ?? 'neutral'} dot>{t(`state.${state}`)}</Badge>
            <OriginBadge t={t} origin={detail.origin}/>
            {detail.favorite ? <Badge tone="accent"><Icon name="star" size={11} filled/> {t('detail.favorite')}</Badge> : null}
          </div>
          <h1>{detail.name}</h1>
          <p>{detail.description || t('detail.description')}</p>
        </div>
        <div className="sf-detail-actions">
          <Button variant="accent" icon="sparkles" onClick={onAskAI} disabled={!modelsAvailable} title={!modelsAvailable ? t('ai.noModel') : undefined}>{t('detail.askAI')}</Button>
          <Button variant="secondary" icon="shield" onClick={onReview} disabled={!modelsAvailable} title={!modelsAvailable ? t('ai.noModel') : undefined}>{t('detail.aiReview')}</Button>
          {(isActive || isDraft) ? <Button variant="secondary" icon="sparkles" onClick={onDescribe} disabled={!modelsAvailable} title={!modelsAvailable ? t('ai.noModel') : t('zh.note')}>{t('zh.action')}</Button> : null}
          {isActive || isDraft ? <Button icon="edit" onClick={onEdit}>{t('detail.edit')}</Button> : null}
          {isDraft ? <Button variant="primary" icon="sparkles" onClick={onPublish}>{t('detail.publish')}</Button> : null}
          {isDisabled ? <Button variant="primary" icon="play" onClick={onEnable}>{t('detail.enable')}</Button> : null}
          {isTrash ? <Button variant="primary" icon="restore" onClick={onRestore}>{t('detail.restore')}</Button> : null}
          {!isDraft && !isTrash ? <Button icon="copy" onClick={onCopy}>{t('detail.copyDraft')}</Button> : null}
          {isActive ? <Button icon="pause" onClick={onDisable}>{t('detail.disable')}</Button> : null}
          {(isActive || isDisabled) ? <IconButton icon="download" label={t('detail.export')} onClick={onExport} variant="outline"/> : null}
          {isTrash ? <Button variant="danger" icon="trash" onClick={onPermanentDelete}>{t('detail.deletePermanent')}</Button> : (!readOnly ? <IconButton icon="trash" label={t('detail.delete')} onClick={onDelete} variant="outline" className="sf-danger-icon"/> : null)}
          <IconButton icon="star" filled={detail.favorite} label={detail.favorite ? t('detail.unfavorite') : t('detail.favorite')} onClick={onToggleFavorite} variant="outline" className={detail.favorite ? 'is-favorite' : ''}/>
        </div>
      </header>
      <Notice tone={noticeTone} icon={noticeIcon}>{t(noticeKey)}</Notice>
      <nav className="sf-tabs" role="tablist" aria-label={detail.name}>
        {tabs.map((item) => (
          <button type="button" role="tab" key={item} aria-selected={activeTab === item} className={activeTab === item ? 'is-active' : ''} onClick={() => setTab(item)}>
            {t(`detail.tab.${item}`)}
            {item === 'files' ? <span className="sf-tab-count">{detail.files?.length ?? 0}</span> : null}
          </button>
        ))}
      </nav>
      <div className="sf-tab-content" role="tabpanel">
        {activeTab === 'overview' ? (
          <div className="sf-overview-grid">
            <div className="sf-overview-main">
              <section className="sf-card">
                <h3>{t('detail.overview')}</h3>
                <p className="sf-description-full">{detail.description || t('detail.notSet')}</p>
                <div className="sf-detail-stats">
                  <div><span>{t('detail.files')}</span><strong>{detail.fileCount}</strong></div>
                  <div><span>{t('detail.size')}</span><strong>{formatBytes(detail.size)}</strong></div>
                  <div><span>{t('detail.updated')}</span><strong>{formatDate(detail.updatedAt, locale)}</strong></div>
                </div>
              </section>
              <section className={`sf-card sf-health-card ${detail.validation.errorCount ? 'has-errors' : detail.validation.warningCount ? 'has-warnings' : 'is-clean'}`}>
                <div className="sf-health-head">
                  <div>
                    <h3>{t('detail.health')}</h3>
                    <p>{detail.validation.errorCount ? t('detail.errors', { n: detail.validation.errorCount }) : detail.validation.warningCount ? t('detail.warnings', { n: detail.validation.warningCount }) : t('detail.healthGood')}</p>
                  </div>
                  <div className="sf-health-mark"><Icon name={detail.validation.errorCount ? 'alert' : detail.validation.warningCount ? 'info' : 'checkCircle'} size={21}/></div>
                </div>
                {detail.validation.issues.length ? <IssueList issues={detail.validation.issues} t={t}/> : null}
                <p className="sf-fineprint">{t('detail.advisory')}</p>
                <div className="sf-health-actions">
                  <Button size="sm" icon="shield" onClick={onReview} disabled={!modelsAvailable}>{t('detail.aiReview')}</Button>
                </div>
              </section>
            </div>
            <aside className="sf-overview-side">
              <section className="sf-card">
                <h3>{t('detail.metadata')}</h3>
                <dl className="sf-meta-view">
                  <MetaRow label={t('detail.origin')}>{t(`origin.${detail.origin}`) === `origin.${detail.origin}` ? detail.origin : t(`origin.${detail.origin}`)}</MetaRow>
                  <MetaRow label={t('detail.location')}><code>{detail.location || t('detail.notSet')}</code></MetaRow>
                  <MetaRow label={t('detail.license')}>{detail.license || t('detail.notSet')}</MetaRow>
                  <MetaRow label={t('detail.compatibility')}>{detail.compatibility || t('detail.notSet')}</MetaRow>
                  <MetaRow label={t('detail.allowedTools')}>{detail.fields?.allowedTools || t('detail.notSet')}</MetaRow>
                  <MetaRow label={t('detail.created')}>{formatDate(detail.createdAt, locale)}</MetaRow>
                  {readOnly && detail.provider ? <MetaRow label={t('detail.source')}>{detail.dshSource} · {detail.provider}</MetaRow> : null}
                  {readOnly && detail.invocation ? (
                    <>
                      <MetaRow label={t('detail.modelInvocable')}>{detail.invocation.modelInvocable ? t('detail.yes') : t('detail.no')}</MetaRow>
                      <MetaRow label={t('detail.userInvocable')}>{detail.invocation.userInvocable ? t('detail.yes') : t('detail.no')}</MetaRow>
                    </>
                  ) : null}
                </dl>
                {detail.fields?.metadata && Object.keys(detail.fields.metadata).length > 0 ? (
                  <div className="sf-custom-meta">
                    <div className="sf-custom-meta-title">{t('detail.metaMap')}</div>
                    <dl className="sf-meta-view">
                      {Object.entries(detail.fields.metadata).map(([key, value]) => <MetaRow key={key} label={key}>{typeof value === 'string' ? value : JSON.stringify(value)}</MetaRow>)}
                    </dl>
                  </div>
                ) : <p className="sf-fineprint sf-custom-empty">{t('detail.noMetadata')}</p>}
              </section>
              {detail.source ? (
                <section className="sf-card sf-source-card">
                  <h3>{t('update.source')}</h3>
                  <dl className="sf-meta-view">
                    {detail.source.type === 'github' ? (
                      <>
                        <MetaRow label={t('update.repository')}>{detail.source.repository}</MetaRow>
                        <MetaRow label={t('update.subpath')}>{detail.source.subpath || '.'}</MetaRow>
                        <MetaRow label={t('update.current')}>{t('update.commit', { commit: String(detail.source.commit ?? '').slice(0, 12) })}</MetaRow>
                      </>
                    ) : (
                      <>
                        <MetaRow label={t('update.storeSkill')}>{detail.source.skillId}</MetaRow>
                        <MetaRow label={t('update.current')}>{t('update.version', { version: detail.source.version })}</MetaRow>
                        <MetaRow label={t('update.sourceStore')}>{detail.source.storeUrl}</MetaRow>
                      </>
                    )}
                  </dl>
                  <div className="sf-source-actions"><Button size="sm" icon="refresh" busy={updateBusy} onClick={onCheckUpdate}>{t('update.check')}</Button></div>
                </section>
              ) : null}
              <section className="sf-card">
                <h3>{t('detail.tags')}</h3>
                <TagEditor t={t} detail={detail} onUpdateMeta={onUpdateMeta} notify={notify}/>
              </section>
            </aside>
          </div>
        ) : null}
        {activeTab === 'content' ? (
          <div className="sf-card sf-content-preview">
            {detail.body?.trim() ? <Markdown source={detail.body}/> : <p className="sf-fineprint">{t('detail.noBody')}</p>}
          </div>
        ) : null}
        {activeTab === 'files' ? <FilesPanel t={t} detail={detail} editable={editableFiles} onDetailChange={onDetailChange} notify={notify}/> : null}
        {activeTab === 'versions' ? <VersionsPanel t={t} locale={locale} detail={detail} onDetailChange={onDetailChange} notify={notify}/> : null}
      </div>
    </div>
  )
}
