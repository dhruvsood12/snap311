package expo.modules.localea11y

import android.content.Context
import android.os.Bundle
import android.text.SpannableString
import android.text.Spanned
import android.text.style.LocaleSpan
import android.view.KeyEvent
import android.view.View
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.Button
import android.widget.RadioButton
import android.widget.TextView
import androidx.core.view.accessibility.AccessibilityNodeInfoCompat
import androidx.core.view.accessibility.AccessibilityNodeInfoCompat.AccessibilityActionCompat
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.util.Locale

fun localeTagged(text: String, lang: String): CharSequence {
  if (lang.isEmpty()) {
    return text
  }
  return SpannableString(text).apply {
    setSpan(LocaleSpan(Locale.forLanguageTag(lang)), 0, length, Spanned.SPAN_INCLUSIVE_INCLUSIVE)
  }
}

class LocaleA11yView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onActivate by EventDispatcher()

  var lang = ""
  var text = ""
  var heading = false
  var role: String? = null
  var checked = false
  var disabled = false

  init {
    importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_YES
  }

  private val actionable: Boolean
    get() = role == "radio" || role == "button"

  fun refresh() {
    isFocusable = actionable && !disabled
    if (actionable) {
      (parent as? View)?.apply {
        isFocusable = false
        isClickable = false
        setOnClickListener(null)
      }
    }
    contentDescription = if (actionable || text.isEmpty()) null else localeTagged(text, lang)
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    refresh()
  }

  private fun confirmKey(keyCode: Int) =
    actionable && !disabled && (keyCode == KeyEvent.KEYCODE_ENTER || keyCode == KeyEvent.KEYCODE_NUMPAD_ENTER || keyCode == KeyEvent.KEYCODE_DPAD_CENTER || keyCode == KeyEvent.KEYCODE_SPACE)

  override fun onKeyDown(keyCode: Int, event: KeyEvent): Boolean {
    if (confirmKey(keyCode)) {
      return true
    }
    return super.onKeyDown(keyCode, event)
  }

  override fun onKeyUp(keyCode: Int, event: KeyEvent): Boolean {
    if (confirmKey(keyCode)) {
      onActivate(mapOf())
      return true
    }
    return super.onKeyUp(keyCode, event)
  }

  override fun onInitializeAccessibilityNodeInfo(info: AccessibilityNodeInfo) {
    super.onInitializeAccessibilityNodeInfo(info)
    val node = AccessibilityNodeInfoCompat.wrap(info)
    if (actionable) {
      node.text = localeTagged(text, lang)
      node.contentDescription = null
    }
    node.isScreenReaderFocusable = text.isNotEmpty()
    node.isHeading = heading
    node.className = when (role) {
      "radio" -> RadioButton::class.java.name
      "button" -> Button::class.java.name
      else -> TextView::class.java.name
    }
    if (role == "radio") {
      node.isCheckable = true
      node.isChecked = checked
    }
    node.isEnabled = !disabled
    if (actionable && !disabled) {
      node.isClickable = true
      node.addAction(AccessibilityActionCompat.ACTION_CLICK)
    }
  }

  override fun performAccessibilityAction(action: Int, arguments: Bundle?): Boolean {
    if (actionable && !disabled && action == AccessibilityNodeInfo.ACTION_CLICK) {
      onActivate(mapOf())
      return true
    }
    return super.performAccessibilityAction(action, arguments)
  }
}
