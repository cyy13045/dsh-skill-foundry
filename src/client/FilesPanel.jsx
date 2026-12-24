import { useRef, useState } from 'react'
import { errorText, fileToBase64, formatBytes, rpc } from './api.js'
import { Icon } from './icons.jsx'
import { Button, EmptyState, IssueList, Modal, Notice } from './primitives.jsx'

function isImagePath(path) {
  return /\.(png|jpe?g|gif|webp|svg)$/i.test(path)
}

export function FilesPanel({ t, detail, editable, onDetailChange, notify }) {
  const [pendingFile, setPendingFile] = useState(null)
  const [filePath, setFilePath] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [preview, setPreview] = useState(null)
  const [previewBusy, setPreviewBusy] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const inputRef = useRef(null)
  const previewTokenRef = useRef(0)

  const chooseFile = () => { setError(''); inputRef.current?.click() }

  const onPicked = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (file.size > 10 * 1024 * 1024) { notify('error', t('files.tooLarge')); return }
    try {
      const dataBase64 = await fileToBase64(file)
      setPendingFile({ name: file.name, dataBase64, size: file.size })
      setFilePath(file.name)
      setError('')
    } catch { notify('error', t('error.generic')) }
  }

  const putFile = async () => {
    if (!pendingFile || busy) return
    setBusy(true); setError('')
    try {
      const exists = detail.files.some((file) => file.path === filePath.trim())
      const updated = await rpc('file.put', { id: detail.id, path: filePath.trim(), dataBase64: pendingFile.dataBase64, replace: exists })
      setPendingFile(null)
      notify('success', t(exists ? 'toast.fileReplaced' : 'toast.fileAdded'))
      onDetailChange(updated)
    } catch (err) { setError(errorText(t, err)) } finally { setBusy(false) }
  }

  const openPreview = async (path) => {
    const token = ++previewTokenRef.current
    setPreviewBusy(true); setPreview({ path, loading: true })
    try {
      const data = await rpc('skill.readFile', { id: detail.id, path })
      if (token !== previewTokenRef.current) return
      setPreview({ ...data, loading: false })
    } catch (err) { if (token === previewTokenRef.current) setPreview({ path, loading: false, error: errorText(t, err) }) } finally { if (token === previewTokenRef.current) setPreviewBusy(false) }
  }

  const removeFile = async () => {
    if (!deleteTarget || busy) return
    setBusy(true); setError('')
    try {
      const updated = await rpc('file.delete', { id: detail.id, path: deleteTarget })
      setDeleteTarget(null)
      notify('success', t('toast.fileDeleted'))
      onDetailChange(updated)
    } catch (err) { setDeleteTarget(null); notify('error', errorText(t, err)) } finally { setBusy(false) }
  }

  return (
    <div className="sf-files-panel">
      <div className="sf-section-head">
        <div><h3>{t('detail.tab.files')}</h3><p>{t('detail.files')} · {detail.files.length}</p></div>
        {editable ? <Button icon="upload" size="sm" onClick={chooseFile}>{t('files.add')}</Button> : null}
        <input ref={inputRef} type="file" hidden onChange={onPicked}/>
      </div>
      {!editable ? <Notice tone="neutral" icon="lock">{t('files.readOnly')}</Notice> : null}
      {detail.files.length <= 1 ? <EmptyState icon="folder">{t('files.empty')}</EmptyState> : null}
      {detail.files.length > 0 ? (
        <div className="sf-file-list">
          {detail.files.map((file) => {
            const script = /\.(sh|bash|zsh|ps1|bat|cmd|js|mjs|cjs|ts|py|rb|pl|php|go|rs|java|exe|dll|so)$/i.test(file.path)
            return (
              <div className="sf-file-row" key={file.path}>
                <div className="sf-file-glyph"><Icon name={file.kind === 'text' ? 'fileText' : 'file'} size={17}/></div>
                <div className="sf-file-copy">
                  <div className="sf-file-name">{file.path}</div>
                  <div className="sf-file-sub">
                    <span>{formatBytes(file.size)}</span>
                    <span>{t(`files.kind.${file.kind}`)}</span>
                    {file.sensitive ? <span className="is-warn"><Icon name="alert" size={12}/>{t('files.sensitive')}</span> : null}
                    {script ? <span className="is-warn"><Icon name="code" size={12}/>{t('files.script')}</span> : null}
                  </div>
                </div>
                <div className="sf-file-actions">
                  <Button variant="ghost" size="sm" icon="eye" onClick={() => openPreview(file.path)}>{t('files.preview')}</Button>
                  {editable && file.path !== 'SKILL.md' ? <Button variant="ghost" size="sm" icon="trash" onClick={() => setDeleteTarget(file.path)}>{t('files.delete')}</Button> : null}
                </div>
              </div>
            )
          })}
        </div>
      ) : null}
      {pendingFile ? (
        <Modal title={t('files.add')} onClose={() => setPendingFile(null)} width="520px" footer={<><Button onClick={() => setPendingFile(null)}>{t('cancel')}</Button><Button variant="primary" icon="upload" busy={busy} onClick={putFile}>{detail.files.some((file) => file.path === filePath.trim()) ? t('files.replace') : t('files.add')}</Button></>}>
          <p className="sf-modal-lede">{pendingFile.name} · {formatBytes(pendingFile.size)}</p>
          <label className="sf-field">
            <span>{t('detail.location')}</span>
            <input data-autofocus value={filePath} onChange={(e) => setFilePath(e.target.value)} placeholder="references/guide.md" spellCheck="false"/>
            <small>references/guide.md · scripts/check.py · assets/logo.png</small>
          </label>
          {detail.files.some((file) => file.path === filePath.trim()) ? <Notice tone="warn" icon="info">{t('files.overwriteWarning', { path: filePath.trim() })}</Notice> : null}
          {error ? <Notice tone="error" icon="alert">{error}</Notice> : null}
        </Modal>
      ) : null}
      {deleteTarget ? (
        <Modal title={t('files.deleteConfirmTitle')} onClose={() => setDeleteTarget(null)} width="480px" footer={<><Button onClick={() => setDeleteTarget(null)}>{t('cancel')}</Button><Button variant="danger" icon="trash" busy={busy} onClick={removeFile}>{t('files.delete')}</Button></>}>
          <p>{t('files.deleteConfirmBody', { path: deleteTarget })}</p>
        </Modal>
      ) : null}
      {preview ? (
        <Modal title={`${t('files.title')} · ${preview.path}`} onClose={() => { previewTokenRef.current += 1; setPreview(null) }} width="780px" className="sf-file-modal">
          {preview.loading ? <div className="sf-inline-loading"><span className="sf-spinner"/>{t('loading')}</div> : preview.error ? <Notice tone="error" icon="alert">{preview.error}</Notice> : preview.kind === 'text' ? (
            <pre className="sf-code-preview">{preview.text}</pre>
          ) : isImagePath(preview.path) && preview.dataBase64 ? (
            <div className="sf-image-preview"><img alt={preview.path} src={`data:image/${preview.path.split('.').pop().toLowerCase() === 'jpg' ? 'jpeg' : preview.path.split('.').pop().toLowerCase()};base64,${preview.dataBase64}`}/></div>
          ) : (
            <Notice tone="neutral" icon="file">{preview.size ? t('files.binaryNote', { size: formatBytes(preview.size) }) : t('files.noPreview')}</Notice>
          )}
        </Modal>
      ) : null}
    </div>
  )
}
