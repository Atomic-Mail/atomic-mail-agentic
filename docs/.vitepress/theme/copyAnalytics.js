// One instance per VitePress document. Only predefined labels and 1-based
// code block positions leave the page, including for hidden tab variants.
const register = '.quickstart #register-an-inbox + .path-tabs__panel button.copy'

export function trackCopies(doc) {
  const slots = new Map()
  const page = doc.querySelector('.page-actions__btn')
  if (!page) return
  slots.set(page, { copy_kind: 'page', copy_slot: 'page' })
  doc.querySelectorAll('div[class*="language-"] > button.copy').forEach((button, i) => {
    slots.set(button, {
      copy_kind: button.matches(register) ? 'register' : 'code',
      copy_slot: String(i + 1)
    })
  })

  function emit(button, name, status) {
    if (!slots.has(button) || !button.isConnected) return
    try {
      window.gtag?.('event', name, {
        copy_surface: 'docs', copy_version: 'copy_v1', ...slots.get(button),
        ...(status ? { copy_status: status } : {})
      })
    } catch { /* Analytics must not interfere with copying. */ }
  }

  const timers = new Map()
  function cancel(button) {
    clearTimeout(timers.get(button))
    timers.delete(button)
  }
  const visible = new Set()
  const observer = window.IntersectionObserver && new IntersectionObserver(entries => {
    for (const { target, intersectionRatio, isIntersecting } of entries) {
      cancel(target)
      if (document.visibilityState !== 'visible' || !isIntersecting ||
          intersectionRatio < 0.5 || visible.has(target)) continue
      timers.set(target, setTimeout(() => {
        timers.delete(target)
        if (document.visibilityState !== 'visible' || !target.getClientRects().length) return
        visible.add(target)
        observer.unobserve(target)
        emit(target, 'copy_visible')
      }, 1000))
    }
  }, { threshold: 0.5 })

  function refresh() {
    observer?.disconnect()
    timers.forEach((_, button) => cancel(button))
    if (document.visibilityState !== 'visible') return
    for (const button of slots.keys()) {
      if (!visible.has(button)) observer?.observe(button)
    }
  }
  refresh()
  document.addEventListener('visibilitychange', refresh)

  // VitePress owns each write. Its fallback inserts a readonly textarea
  // and marks "copied" even when execCommand fails. Neither that marker nor
  // overlapping writes can confirm which copy succeeded.
  const pending = new Map()
  function codeClick({ target }) {
    if (target === page || !slots.has(target)) return
    emit(target, 'copy_attempt')
    if (pending.has(target)) {
      pending.get(target).ambiguous = true
      emit(target, 'copy_result', 'unconfirmed')
      return
    }
    const state = { ambiguous: false, finish }
    const changes = new MutationObserver(records => {
      if (records.some(r => Array.from(r.addedNodes).some(
        node => node instanceof HTMLTextAreaElement && node.readOnly
      ))) return finish('unconfirmed')
      if (records.some(r => r.target === target) && target.classList.contains('copied')) {
        finish(state.ambiguous ? 'unconfirmed' : 'success')
      }
    })
    const timeout = setTimeout(() => finish('unconfirmed'), 15000)
    function finish(status) {
      changes.disconnect()
      clearTimeout(timeout)
      pending.delete(target)
      if (status) emit(target, 'copy_result', status)
    }
    pending.set(target, state)
    changes.observe(target, { attributes: true, attributeFilter: ['class'] })
    changes.observe(document.body, { childList: true })
  }
  doc.addEventListener('click', codeClick)

  return {
    attempt: () => emit(page, 'copy_attempt'),
    result: status => emit(page, 'copy_result', status),
    stop() {
      slots.clear()
      refresh()
      pending.forEach(state => state.finish())
      document.removeEventListener('visibilitychange', refresh)
      doc.removeEventListener('click', codeClick)
    }
  }
}
