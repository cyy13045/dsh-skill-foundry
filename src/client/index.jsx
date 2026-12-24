import { App } from './App.jsx'
import { FoundryGlyph } from './icons.jsx'
import { NS, en, zh, makeTranslator } from './i18n.js'
import css from './styles.css'

const PANEL_ID = 'skill-foundry'

function FoundryPanelIcon({ size = 18 }) {
  return <FoundryGlyph size={size}/>
}

export const inject = ['slots', 'locale']

export function apply(ctx) {
  ctx.effect(() => {
    const tag = document.createElement('style')
    tag.dataset.plugin = 'dsh-skill-foundry'
    tag.textContent = css
    document.head.append(tag)
    return () => tag.remove()
  }, 'dsh-skill-foundry: styles')

  ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'dsh-skill-foundry: dictionaries')
  const bound = ctx.locale.bind(NS)
  const fallbackT = makeTranslator(bound)

  function Page(props) {
    return <App {...props} t={typeof props.t === 'function' ? props.t : fallbackT}/>
  }

  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist',
    id: PANEL_ID,
    order: 30,
    label: () => bound('title'),
  }, FoundryPanelIcon))

  ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main',
    key: PANEL_ID,
    locale: NS,
    inject: () => ({
      getLocale: () => ctx.locale.getLocale?.().active ?? ctx.locale.getSnapshot?.().active ?? 'en',
    }),
  }, Page))
}
