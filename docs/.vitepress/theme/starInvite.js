// Shared with the home page embed. One boolean preference, no user or account ID.
const key = 'am_star_copy_v1'
const day = 24 * 60 * 60
const viewedLifetime = 7 * day
const actionLifetime = 365 * day
const sites = ['atomicmail.ai', 'www.atomicmail.ai', 'docs.atomicmail.ai']
const repo = 'https://github.com/Atomic-Mail/atomic-mail-agentic'
const star = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="m12 2.4 2.91 6.09 6.73.92-4.9 4.68 1.2 6.65L12 17.5l-5.94 3.24 1.2-6.65-4.9-4.68 6.73-.92Z"/></svg>'
const close = '<svg aria-hidden="true" viewBox="0 0 20 20"><path d="M5 5l10 10M15 5 5 15"/></svg>'

export function starEvent(action, placement) {
  try {
    window.gtag?.('event', 'github_star_' + action, { placement })
  } catch { /* Analytics must never affect copy or navigation. */ }
}

function seen() {
  try { return document.cookie.split(';').some(value => value.trim() === key + '=1') }
  catch { return true }
}

function remember(maxAge) {
  try {
    const scope = sites.includes(location.hostname) ? '; Domain=atomicmail.ai; Secure' : ''
    document.cookie = key + '=1; Path=/; Max-Age=' + maxAge + '; SameSite=Lax' + scope
    return seen()
  } catch { return false }
}

export function starInvitation() {
  let active
  function hide() { active?.() }
  function show(trigger, placement, toolbar = null) {
    if (active) { hide(); return }
    if (!navigator.cookieEnabled || seen() || !trigger.isConnected || document.visibilityState !== 'visible' ||
        !window.IntersectionObserver) return
    const node = document.createElement('div')
    node.style.visibility = 'hidden'
    node.className = 'am-invite ' + (toolbar ? 'am-inline' : 'am-docpage')
    const link = document.createElement('a')
    link.href = repo
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
    link.className = 'am-star-link'
    link.innerHTML = star + '<span>Star <span class="am-full-label">us </span>on <span translate="no">GitHub</span></span>'
    const dismiss = document.createElement('button')
    dismiss.type = 'button'
    dismiss.className = 'am-star-close'
    dismiss.setAttribute('aria-label', 'Dismiss GitHub invitation')
    dismiss.innerHTML = close
    node.append(link, dismiss)

    let viewed = false
    let timer
    function dispose() {
      if (active !== dispose) return
      active = null
      container.classList.remove('am-star-shown')
      observer.disconnect()
      clearTimeout(timer)
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('pagehide', dispose)
      window.removeEventListener('resize', placeRegister)
      const restore = node.contains(document.activeElement)
      node.remove()
      if (restore && trigger.isConnected) trigger.focus({ preventScroll: true })
    }
    function record() {
      if (active !== dispose) return false
      if (viewed) return true
      if (seen() || !remember(viewedLifetime)) { dispose(); return false }
      viewed = true
      node.style.visibility = ''
      observer.disconnect()
      document.removeEventListener('visibilitychange', check)
      starEvent('view', placement)
      return true
    }
    let inView = false
    function check() { if (inView && document.visibilityState === 'visible') record() }
    const observer = new IntersectionObserver(([entry]) => {
      inView = entry.intersectionRatio >= 0.5
      check()
    }, { threshold: 0.5 })
    function respond(action) {
      if (!record()) return
      remember(actionLifetime)
      starEvent(action, placement)
    }
    function dismissPrompt() {
      respond('dismiss')
      dispose()
    }
    function onKey(e) {
      if (e.key !== 'Escape' || e.defaultPrevented || !viewed) return
      if (e.target === trigger || node.contains(e.target) || e.target === document.body) dismissPrompt()
    }
    function activate(e) {
      if (e.type === 'auxclick' && e.button !== 1) return
      respond('click')
      setTimeout(dispose, 0)
    }
    function resume() {
      clearTimeout(timer)
      timer = setTimeout(() => {
        if (!node.matches(':hover, :focus-within')) dispose()
      }, 8000)
    }
    link.addEventListener('click', activate)
    link.addEventListener('auxclick', activate)
    dismiss.addEventListener('click', dismissPrompt)
    node.addEventListener('pointerenter', () => clearTimeout(timer))
    node.addEventListener('pointerleave', resume)
    node.addEventListener('focusin', () => clearTimeout(timer))
    node.addEventListener('focusout', resume)
    const container = placement === 'docs_register'
      ? trigger.closest('.quickstart .path-tabs__panel > div')
      : toolbar || trigger.closest('.page-actions')
    function placeRegister() {
      // When Copy is near the bottom edge, use the space alongside the step
      // title (or just above it on narrow screens). Never cover a code line.
      const box = container.getBoundingClientRect()
      if (box.bottom + 36 <= window.innerHeight) {
        node.style.top = ''
        return
      }
      const title = container.parentElement.previousElementSibling.getBoundingClientRect()
      const center = title.top + (title.width >= 420 ? title.height / 2 : -16)
      node.style.top = (center - box.top) + 'px'
    }
    container?.append(node)
    if (!node.isConnected) return
    container.classList.add('am-star-shown')
    if (placement === 'docs_register') {
      placeRegister()
      window.addEventListener('resize', placeRegister)
    }
    active = dispose
    document.addEventListener('keydown', onKey)
    document.addEventListener('visibilitychange', check)
    window.addEventListener('pagehide', dispose)
    observer.observe(link)
    resume()
  }
  return { show, hide }
}
