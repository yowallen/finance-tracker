import { useEffect, useState } from 'react'
import { readStorage, writeStorage } from './storage'

const IOS_HINT_KEY = 'ledger.iosInstallHintDismissed'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
}

function isStandalone(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches
    || ('standalone' in navigator && Boolean((navigator as Navigator & { standalone?: boolean }).standalone))
}

function isIosBrowser(): boolean {
  return /iphone|ipad|ipod/i.test(navigator.userAgent)
}

export function useInstallPrompt() {
  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEvent | null>(null)
  const [standalone, setStandalone] = useState(isStandalone)
  const [iosHintDismissed, setIosHintDismissed] = useState(() => readStorage(IOS_HINT_KEY) === '1')

  useEffect(() => {
    function onPrompt(event: Event) {
      event.preventDefault()
      setPromptEvent(event as BeforeInstallPromptEvent)
    }
    function onInstalled() {
      setStandalone(true)
      setPromptEvent(null)
    }
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  async function install() {
    if (!promptEvent) return
    await promptEvent.prompt()
    setPromptEvent(null)
  }

  function dismissIosHint() {
    writeStorage(IOS_HINT_KEY, '1')
    setIosHintDismissed(true)
  }

  return {
    canInstall: Boolean(promptEvent) && !standalone,
    install,
    showIosHint: isIosBrowser() && !standalone && !iosHintDismissed,
    dismissIosHint,
    standalone,
  }
}
