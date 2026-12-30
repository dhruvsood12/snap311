/**
 * A press on a 911 button goes out only if it belongs to a touch in which a finger landed on that button (#393). A touch
 * lasts from the first finger on the screen until all are off.
 *
 * React Native sends a press when a lift leaves no finger on the screen. If what lay under a resting thumb has left the page,
 * its lift reaches nobody. A 911 button that another finger had tapped then stayed the one being pressed, and the next tap
 * anywhere, on Back for example, sent the old press out.
 *
 * So the button notes which elements lie under the fingers when one lands on it. While fingers of this touch come and go, the
 * app's outermost view adds each one that lands and takes out each one that lifts, and no other. The press counts if the
 * finger that lifts is one of them. React Native gives a button the touch by the very same landing, so a press that belongs
 * to a finger on the button isn't held. One finger on the button calls at any moment, even if the outermost view heard
 * nothing.
 *
 * A screen that an iPhone shows as a window of its own counts its fingers by itself (RNSScreen.mm). So this goes by elements,
 * whose numbers are unique in the whole app, and not by "the first finger". React Native also takes a lift in that window
 * for the last one, although fingers may still rest on the page below, and sends their press then. The same goes the other
 * way round. Nothing says there whether they do, so with a finger in such a window the press counts, an old one too, as
 * without this file. The only such screen is the welcome opened from
 * About, and no page with a 911 button opens it or lies in it.
 *
 * Where a lift has its element from: an iPhone keeps
 * the element that this finger landed on (RCTSurfaceTouchHandler.mm, CreateTouchWithUITouch), and Android names the one the
 * first finger landed on (JSTouchDispatcher.kt, TouchesHelper.kt). If an event names none, the press counts.
 *
 * A press without a finger, from a key or a screen reader, always counts.
 *
 * What it doesn't change: beside a resting finger, a tap on a 911 button can still be lost (#361). A tap beside a thumb whose
 * element has gone doesn't call late any more, and tapping again calls at once.
 *
 * On Android a further finger's event names the first finger's element, so a button never hears of it. That holds no press
 * that comes today, because there the button only gets the touch if the first finger landed on it. One order is left: the
 * label inside a button leaves under a finger, and in the next touch a further finger lands on the button. All 911 labels are
 * fixed text and stay as long as their button. `latepress.test.mjs` holds that.
 */
import type { GestureResponderEvent } from 'react-native';

type Fingers = GestureResponderEvent['nativeEvent']['touches'];

/** The elements under the fingers of a touch that had a finger on a 911 button. `null` stands for one that wasn't named. */
const touched = new Set<number | null>();

const elements = (fingers: Fingers) => fingers.map(({ target }) => target ?? null);
const note = (fingers: Fingers) => elements(fingers).forEach((element) => touched.add(element));
const belongs = (fingers: Fingers) =>
  touched.has(null) || elements(fingers).some((element) => element === null || touched.has(element));

/** The elements that were touched in a window of its own. */
const above = new Set<number | null>();

function goesOn({ nativeEvent: { touches, changedTouches } }: GestureResponderEvent) {
  if (belongs(touches) || belongs(changedTouches)) {
    elements(changedTouches).forEach((element) => touched.delete(element));
    note(touches);
  }
}

/** For the app's outermost view, so that every finger on any page and on the tab bar is heard. It only listens. */
export const listening = { onTouchStartCapture: goesOn, onTouchEndCapture: goesOn, onTouchCancelCapture: goesOn };

/** For the outermost view of a screen that an iPhone shows as a window of its own. */
export const inOwnWindow = {
  onTouchStartCapture: ({ nativeEvent }: GestureResponderEvent) => {
    elements(nativeEvent.changedTouches).forEach((element) => above.add(element));
  },
};

/** For a 911 button: `{...noLatePress(call)}` in place of `onPress={call}`. */
export function noLatePress(onPress: () => void) {
  return {
    onPress: (event?: GestureResponderEvent) => {
      const lifted = event?.nativeEvent.changedTouches;
      if (!lifted || belongs(lifted) || [...elements(lifted), ...touched].some((element) => above.has(element))) {
        onPress();
      }
    },
    onTouchStartCapture: ({ nativeEvent }: GestureResponderEvent) => note(nativeEvent.touches),
  };
}
