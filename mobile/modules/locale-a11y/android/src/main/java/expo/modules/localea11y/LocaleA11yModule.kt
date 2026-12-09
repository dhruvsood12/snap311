package expo.modules.localea11y

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class LocaleA11yModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("LocaleA11y")

    View(LocaleA11yView::class) {
      Events("onActivate")

      OnViewDidUpdateProps { view: LocaleA11yView ->
        view.refresh()
      }

      Prop("lang") { view: LocaleA11yView, lang: String ->
        view.lang = lang
      }

      Prop("text") { view: LocaleA11yView, text: String ->
        view.text = text
      }

      Prop("heading") { view: LocaleA11yView, heading: Boolean ->
        view.heading = heading
      }

      Prop("role") { view: LocaleA11yView, role: String? ->
        view.role = role
      }

      Prop("checked") { view: LocaleA11yView, checked: Boolean ->
        view.checked = checked
      }

      Prop("disabled") { view: LocaleA11yView, disabled: Boolean ->
        view.disabled = disabled
      }
    }
  }
}
