export type WelcomeCard = { title: string; body: string };

export const WELCOME_CARDS: WelcomeCard[] = [
  {
    title: 'Snap a street problem',
    body: 'Take or choose a photo of something broken on the street. Fixline suggests what kind of problem it is and which city department usually handles it, then writes a report in your language.',
  },
  {
    title: 'You decide what gets sent',
    body: 'Fixline never files a report for you. Read it, then copy it into sf311.org or the SF311 app if you want the city to see it. Fixline is not for emergencies. Call 911 if someone is in danger.',
  },
  {
    title: 'Your photo and location',
    body: "To suggest the problem and write the report, Fixline sends your photo, location, address and any note you add to its server and to Claude, Anthropic's AI. Fixline doesn't save the photo. The location comes from the photo, your phone or an address you type. Your phone's map service, Apple or Google, turns the location into an address, or a typed address into a location, and Fixline's server asks DataSF, the city's open data, for similar reports nearby.\n\nIf you add a report to the live map, the map keeps the problem type, department and place, and how the place was found: the photo, your phone or an address you typed. It also keeps the report's language, how the decision was made, how many open city reports were nearby, when you added it and how many times people said they saw it too. It never keeps the photo. Fixline doesn't send the address or the report's text to the live map. Older reports on the map may still show an address.",
  },
];

export function welcomePosition(index: number) {
  return `${index + 1} of ${WELCOME_CARDS.length}`;
}

export function welcomeHeadingLabel(index: number) {
  return `${WELCOME_CARDS[index].title}, ${welcomePosition(index)}`;
}

export type WelcomeStore = { seen(): boolean; markSeen(): void };

export function welcomeGate(store: WelcomeStore) {
  let shown = false;
  return {
    shouldShow() {
      if (shown) {
        return false;
      }
      let seen = false;
      try {
        seen = store.seen();
      } catch {
        seen = false;
      }
      if (seen) {
        return false;
      }
      shown = true;
      return true;
    },
    opened() {
      shown = true;
    },
    markSeen() {
      try {
        store.markSeen();
      } catch {
        return;
      }
    },
  };
}
