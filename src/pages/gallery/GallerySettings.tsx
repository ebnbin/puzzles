import { useEffect, useRef, useState } from 'react'
import { forgetEverything } from '../../engine/saves'
import { openManual } from '../manual/Manual'
import { manualHref, useLang, useStrings } from '../../i18n'
import { checkOffline, downloadOffline, useOffline } from '../../offline'
import Dialog from '../../ui/Dialog'
import Icon from '../../ui/Icon'
import { useScrollLock } from '../../ui/useScrollLock'
import { setAssist, useAssist } from '../puzzle/useAssist'
import { setArrows, useArrows } from '../puzzle/useArrows'
import { setPrefer, usePrefer } from '../puzzle/usePrefer'
import { setShortcuts, useShortcuts } from '../puzzle/useShortcuts'
import { COMMIT, COMMIT_URL } from '../../version'

const ARMED_MS = 3000

const megabytes = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`

function OfflineSetting() {
  const t = useStrings()
  const offline = useOffline()
  useEffect(() => {
    checkOffline()
  }, [])

  switch (offline.kind) {
    case 'unsupported':
      return null
    case 'idle':
    case 'checking':
    case 'loading':
    case 'ready':
      return (
        <div className="setting">
          <span className="setting-text">
            {t.settings.offline}
            <em>
              {offline.kind === 'loading'
                ? t.settings.offlineLoading
                : offline.kind === 'ready'
                  ? t.settings.offlineReady
                  : t.settings.offlineChecking}
            </em>
          </span>
          {offline.kind === 'loading' && (
            <span className="setting-value">
              {Math.floor((offline.done / offline.total) * 100)}%
            </span>
          )}
          {offline.kind === 'ready' && <Icon name="done" size={18} />}
        </div>
      )
    case 'absent':
    case 'stale':
    case 'failed':
      return (
        <button type="button" className="setting setting-link" onClick={downloadOffline}>
          <span className="setting-text">
            {t.settings.offline}
            <em>
              {offline.kind === 'stale'
                ? t.settings.offlineStale
                : offline.kind === 'failed'
                  ? t.settings.offlineFailed
                  : t.settings.offlineHint}
            </em>
          </span>
          {offline.kind === 'absent' && offline.bytes !== null && (
            <span className="setting-value">{megabytes(offline.bytes)}</span>
          )}
          <Icon name="download" size={18} />
        </button>
      )
  }
}

export default function GallerySettings({
  lockAt,
  onClose,
}: {
  lockAt: number
  onClose: () => void
}) {
  const t = useStrings()
  const [lang] = useLang()
  const arrows = useArrows()
  const assist = useAssist()
  const prefer = usePrefer()
  const shortcuts = useShortcuts()
  useScrollLock(lockAt)

  const [asking, setAsking] = useState(false)
  const timer = useRef(0)
  const byKeyboard = useRef(false)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const arm = (event: React.MouseEvent) => {
    window.clearTimeout(timer.current)
    // click 的 detail===0 即键盘触发(Enter/Space 合成的 click):键盘用户不设 3 秒 disarm 倒计时,
    // 焦点移给确认键。
    byKeyboard.current = event.detail === 0
    setAsking(true)
    if (byKeyboard.current) return
    timer.current = window.setTimeout(() => setAsking(false), ARMED_MS)
  }

  const erase = () => {
    window.clearTimeout(timer.current)
    forgetEverything()
    window.location.reload()
  }

  return (
    <Dialog
      label={t.settings.title}
      title={t.settings.title}
      onClose={onClose}
      className="dialog-settings"
    >
      <label className="setting">
        <span className="setting-text">
          {t.settings.arrows}
          <em>{t.settings.arrowsHint}</em>
        </span>
        <input
          type="checkbox"
          checked={arrows}
          onChange={(e) => setArrows(e.target.checked)}
        />
      </label>

      <label className="setting">
        <span className="setting-text">
          {t.settings.assist}
          <em>{t.settings.assistHint}</em>
        </span>
        <input
          type="checkbox"
          checked={assist}
          onChange={(e) => setAssist(e.target.checked)}
        />
      </label>

      <label className="setting">
        <span className="setting-text">
          {t.settings.prefer}
          <em>{t.settings.preferHint}</em>
        </span>
        <input
          type="checkbox"
          checked={prefer}
          onChange={(e) => setPrefer(e.target.checked)}
        />
      </label>

      <label className="setting">
        <span className="setting-text">
          {t.settings.shortcuts}
          <em>{t.settings.shortcutsHint}</em>
        </span>
        <input
          type="checkbox"
          checked={shortcuts}
          onChange={(e) => setShortcuts(e.target.checked)}
        />
      </label>

      <OfflineSetting />

      <a
        className="setting setting-link"
        href={manualHref(lang)}
        onClick={(e) => {
          e.preventDefault()
          onClose()
          openManual()
        }}
      >
        <span className="setting-text">
          {t.settings.manual}
          <em>{t.settings.manualHint}</em>
        </span>
        <Icon name="caret" size={18} />
      </a>

      {COMMIT !== '' && (
        <a
          className="setting setting-link"
          href={COMMIT_URL}
          target="_blank"
          rel="noreferrer"
        >
          <span className="setting-text">
            {t.settings.version}
            <em>{t.settings.versionHint}</em>
          </span>
          <span className="setting-value">{COMMIT}</span>
        </a>
      )}

      {asking ? (
        <div className="setting setting-danger">
          <span className="setting-text">
            {t.settings.erase}
            <em role="status">{t.settings.eraseWhat}</em>
          </span>
          <button type="button" className="setting-do" onClick={erase} autoFocus={byKeyboard.current}>
            {t.settings.eraseConfirm}
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="setting setting-link setting-danger"
          onClick={arm}
        >
          <span className="setting-text">
            {t.settings.erase}
            <em>{t.settings.eraseHint}</em>
          </span>
          <Icon name="trash" size={18} />
        </button>
      )}
    </Dialog>
  )
}
