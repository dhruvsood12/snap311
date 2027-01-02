export type PolicyLink = { label: string; url: string };

export type PolicyBlock = string | { bullets: readonly string[] } | { links: readonly PolicyLink[] };

export type PolicySection = { id: string; heading: string; body: readonly PolicyBlock[] };

export type PolicyDocument = {
  title: string;
  short: string;
  updated: string;
  intro: readonly string[];
  sections: readonly PolicySection[];
};

export const OPERATOR = 'Fixline, an independent project by Dhruv Sood';

export const CONTACT =
  "To contact us, open an issue in the snap311 project on GitHub, where Fixline's code lives. You need a GitHub account to open one. Issues are public, so don't include personal information.";

export const CONTACT_LINK: PolicyLink = { label: 'snap311 issues on GitHub', url: 'https://github.com/dhruvsood12/snap311/issues' };

export const PRIVACY_UPDATED = 'Last updated: January 2, 2027';

export const TERMS_UPDATED = 'Last updated: December 28, 2026';

export const MAP_BACKEND_DESCRIBED = 'ba34103';

export const DEPLOY_DEPENDENT_MAP_SECTION: PolicySection = {
  id: 'live-map',
  heading: 'The live map',
  body: [
    'Nothing goes on the live map unless you tap Add to map after a report is written. When you do, the map service stores:',
    {
      bullets: [
        'the kind of problem and the agency that usually handles it',
        'the location the app used, rounded to about 100 meters',
        'the name of the area near that location, such as a neighborhood, if one was found',
        'how the location was found: your phone, the photo or an address you typed',
        "the report's language",
        "how the category was chosen: the app's top guess and its confidence, the category you picked, whether the written report agreed, and the model version",
        'how many open city reports were nearby, if that was checked',
        'the time it was added',
      ],
    },
    'It does not store your photo, your note, the report text, the street address or anything that names you.',
    "When you tap +1 this report, the map service adds one to that entry's count. It does not record who tapped.",
    "For about a day, the map service also keeps a short record of each Add to map and +1, so that a repeated request isn't counted twice. The record has a random number, the map entry and, for a +1, the new count. It doesn't say who tapped.",
    'Anyone can see the map. The map service gives out only the kind of problem, the kind of city work it belongs to, the rounded location, the day it was added, the +1 count and, if one was found, the name of the area near it. Entries we made up to show how the map works are marked as demo.',
    "The app doesn't offer to add encampment reports to the map, and the map service refuses them.",
    "Map entries are hidden from the map after 90 days and deleted within about a day after that. The demo reports, which we made up, stay. To ask us to remove an entry, use the contact details below. Tell us the neighborhood or a rough area, the day and the kind of problem. Requests are public, so never give a street address. An entry doesn't say who added it.",
  ],
};

export const PRIVACY: PolicyDocument = {
  title: 'Privacy Policy',
  short: 'Privacy',
  updated: PRIVACY_UPDATED,
  intro: [
    'In this policy, "we" means Dhruv Sood, who runs Fixline. It explains what Fixline collects, who receives it, how long it is kept and what you can do about it.',
    'Fixline is a free app. You photograph a street problem. Fixline suggests what kind of problem it is and where to report it, and it can draft a report for you. You decide whether to file the report with your city. Fixline never files anything for you.',
    "This policy covers the Fixline app and its server. It doesn't cover the websites and apps where you file a report, which have their own policies.",
  ],
  sections: [
    {
      id: 'summary',
      heading: 'The short version',
      body: [
        {
          bullets: [
            "We don't sell your personal information. We don't use ads, analytics or tracking tools, and there are no accounts.",
            "Your photo and location go to our server so it can identify the problem, and your note goes too if you tap Write my report. The server doesn't keep them afterward.",
            'They go to Anthropic, which makes the AI Claude, only if you tap Write my report.',
            "Nothing goes on the live map unless you tap Add to map, and anyone can see what's on it.",
          ],
        },
      ],
    },
    {
      id: 'collect',
      heading: 'What we collect',
      body: [
        {
          bullets: [
            'Photo: the photo you take or choose. The app sends a smaller copy, at most 1280 pixels on its longest side.',
            "Location: your phone's location, the location saved in a photo you choose, or an address you type. If you choose a photo from your library, the app reads the location and time saved in it, on your phone, to suggest where the problem is.",
            'Note: anything you type in the note box, up to 500 characters.',
            'Report language: the language you pick for the report.',
            'Your choices: for example, the category you pick, and whether you confirm that the problem matches an open city report.',
            "IP address: your phone's internet address. Every server your phone connects to sees it.",
          ],
        },
        'We never ask for your name, email address, phone number or contacts.',
      ],
    },
    {
      id: 'recipients',
      heading: 'Who receives what',
      body: [
        'This is everything that leaves your phone, and who receives it.',
        {
          bullets: [
            'Our server, when you tap Identify: the photo and the location. Then the kind of problem and the location, to look up city data. It also receives your IP address with every request.',
            'Our server, when you tap Write my report: the photo, the location and the street address shown in the app, your note, the report language, the suggested categories with their confidence, and the category you chose. The app adds lines to your note when they apply, such as an address you typed or that you confirmed a match with an open city report.',
            "Our server, when you tap Add to map: the kind of problem and its agency, the location rounded to about 100 meters and how it was found, the report's language, how the category was chosen, and how many open city reports were nearby, if that was checked. Our server passes this on to Convex, with the name of the area near that location, if one was found. The app doesn't send your photo, your note, the street address or the report text for this.",
            'Our server, when you tap +1 this report: which map entry it is. Our server passes that on to Convex.',
            'Anthropic, which makes Claude, only when you tap Write my report: our server sends the photo, the street address, the location to about 1 meter, your note, the report language, the suggested categories, your choice and the city data found nearby. Anthropic gets this from our server, not from your phone, so it does not get your IP address. For how long Anthropic keeps what we send, see How long we keep it.',
            "DataSF, San Francisco's open-data service: for a point in San Francisco, our server sends the location being checked and the kind of problem, to find similar open reports nearby and the nearest address in city records. DataSF does not get your photo, your note or your IP address.",
            "Los Angeles and San Diego open data: for a point in Los Angeles, our server sends a small area around it and the kind of problem to the city's open-data service, which publishes MyLA311 cases, to find similar open reports nearby. Los Angeles does not get your photo, your note or your IP address. For a point in San Diego, our server searches its own daily copy of the city's public Get It Done file, so nothing about you is sent. For a point anywhere else in California, nothing is sent to a city. Our server finds the city or county from its own copy of a public boundary map.",
            "Convex, which runs the live map service: only what The live map, below, describes. Our server sends it what you add to the map, so Convex doesn't get your IP address with that. Convex does see your IP address when the app connects to the map to show it.",
            "Apple or Google, through your phone's geocoding service: your location, or the location saved in a photo, to find its street address. When you type an address, the app sends what you type, as you type. If you didn't name the city, it may also send it once for each city Fixline covers, with that city's name added. To find or check the address, the app may also send what you typed again with the full name of the city you named, a city's or county's name by itself, or a point the service found. On iPhone this is Apple's service. On Android it is the service your phone provides, usually Google's.",
            'Apple Maps on iPhone, or Google Maps on Android: the map area you look at, to draw the live map.',
            'A tunnel service, such as Cloudflare, may carry traffic between the app and our server. If one is used, it can see that traffic and your IP address.',
            "Expo: for now, Fixline runs inside Expo Go, an app made by Expo. Expo Go loads Fixline's code from a development server that we run. Fixline's own code sends nothing to Expo. Expo's policy covers Expo Go itself.",
          ],
        },
        "Nothing goes to your city's 311 service unless you file the report yourself. Fixline can open the city's or county's page for reporting problems for you. Some of these pages are run by another company. Once you file, the policy of the page you use applies.",
      ],
    },
    DEPLOY_DEPENDENT_MAP_SECTION,
    {
      id: 'photo',
      heading: 'Your photo on your phone',
      body: [
        {
          bullets: [
            "Fixline doesn't save photos to your photo library. Your original photo there is never changed or deleted.",
            "To send a photo, the app makes its own copies of it in the app's storage. After Fixline identifies the photo, the app deletes its copies when you leave the result screen, or at its next cleanup if a delete doesn't finish. It cleans up when it starts and each time you pick a photo.",
            "If the photo couldn't be identified, or you went back before a result, the app keeps one copy so you can try again. It deletes that copy when you pick your next photo or the next time the app starts.",
            'To find leftover copies, the app keeps a short list of their file names, not the photos themselves.',
            'This covers copies on your phone only. For copies sent to our server, Anthropic or others, see How long we keep it.',
          ],
        },
      ],
    },
    {
      id: 'retention',
      heading: 'How long we keep it',
      body: [
        {
          bullets: [
            'Our server keeps your photo, location and note only while it answers your request. A large photo may sit in a temporary file during the request. None of them is saved after the answer.',
            'Our server keeps your IP address in memory to limit how many requests it answers from each address. Counters for written reports and for the live map are dropped after about a day without use, and others after about a minute, the next time the server checks. All of them are lost when the server restarts.',
            "Our server's log lines name the kind of problem and any errors. Location details are removed from logged web addresses. If the server's access log is turned on, it also records your IP address and which part of the server you used. There is no set schedule for deleting these logs.",
            'Map entries: see The live map, above.',
            "Anthropic, the city data services, Convex, Apple, Google, Expo and any tunnel service keep what they receive under their own policies. Links are at the end of this policy. We can't delete what they hold.",
            "Anthropic usually keeps what we send it for a report, and the report Claude writes, for about 30 days. Then it deletes them. If its automated safety checks flag something, it can keep that for up to 2 years, and approved Anthropic staff may read it. It can also keep data longer if the law requires. By default, Anthropic doesn't use any of this to train its AI.",
            "On your phone, Fixline keeps a marker that you've seen the welcome screens. It remembers the +1s you gave only until the app closes. A report you copy stays on your clipboard until you copy something else.",
          ],
        },
      ],
    },
    {
      id: 'not-do',
      heading: "What we don't do",
      body: [
        {
          bullets: [
            "We don't sell your personal information.",
            "We don't share it for advertising.",
            "We don't use ads, analytics or tracking tools, and we don't build profiles.",
            "We don't file reports or contact the city for you.",
          ],
        },
        "Because we don't track you across apps or websites, a Do Not Track or Global Privacy Control signal doesn't change how Fixline works.",
      ],
    },
    {
      id: 'choices',
      heading: 'Your choices',
      body: [
        {
          bullets: [
            'Location access is optional. If you say no, you can type an address in California instead. Fixline needs a location or an address to route a report.',
            'Nothing goes to Anthropic unless you tap Write my report.',
            'Nothing goes on the live map unless you tap Add to map.',
            "You can turn off camera, photo and location access in your phone's settings. While Fixline runs inside Expo Go, these settings belong to Expo Go.",
          ],
        },
      ],
    },
    {
      id: 'california',
      heading: 'Your California privacy rights',
      body: [
        'If you live in California, you have the right to:',
        {
          bullets: [
            'know what personal information we collect about you, where it comes from, why we use it and who receives it',
            'ask us to delete personal information we hold about you',
            'ask us to correct personal information about you that is wrong',
            'not be treated differently for using these rights',
          ],
        },
        "We don't sell your personal information, and we don't share it for advertising.",
        "To make a request, use the contact details below. Someone you authorize can also make a request for you. Apart from the IP addresses described in How long we keep it, our server keeps nothing tied to you after your request, and map entries aren't linked to a person, so we may have nothing to find. If you ask about a map entry, tell us the neighborhood or a rough area, the day and the kind of problem. Requests are public, so never give a street address.",
      ],
    },
    {
      id: 'children',
      heading: 'Children',
      body: [
        "Fixline is not directed at children under 13, and we don't knowingly collect personal information from children under 13. If you believe a child under 13 has used Fixline, contact us, and we will delete what we can find.",
      ],
    },
    {
      id: 'safety',
      heading: 'Protecting your information',
      body: [
        {
          bullets: [
            'The key that lets our server use Claude stays on the server. It is never in the app.',
            'The server limits the size of each request and how many requests it answers from each IP address.',
            "No way of sending or storing data is completely safe, and we can't promise that yours will be.",
          ],
        },
      ],
    },
    {
      id: 'changes',
      heading: 'Changes to this policy',
      body: [
        'If this policy changes, we update this page and the date at the top.',
      ],
    },
    {
      id: 'contact',
      heading: 'Contact',
      body: [OPERATOR, CONTACT, { links: [CONTACT_LINK] }],
    },
    {
      id: 'other-policies',
      heading: "Other companies' policies",
      body: [
        {
          links: [
            { label: 'Anthropic privacy policy', url: 'https://www.anthropic.com/legal/privacy' },
            { label: 'Convex privacy policy', url: 'https://www.convex.dev/legal/documents/privacy.html' },
            { label: 'Apple privacy policy', url: 'https://www.apple.com/legal/privacy/' },
            { label: 'Google privacy policy', url: 'https://policies.google.com/privacy' },
            { label: 'Expo privacy policy', url: 'https://expo.dev/privacy' },
            { label: 'Cloudflare privacy policy', url: 'https://www.cloudflare.com/privacypolicy/' },
          ],
        },
      ],
    },
  ],
};

export const TERMS: PolicyDocument = {
  title: 'Terms of Use',
  short: 'Terms',
  updated: TERMS_UPDATED,
  intro: [
    'In these terms, "we" means Dhruv Sood, who runs Fixline. These terms are an agreement between you and us. By using Fixline, you agree to them. If you don\'t agree, please don\'t use Fixline.',
  ],
  sections: [
    {
      id: 'what',
      heading: 'What Fixline is',
      body: [
        "Fixline is a free app. You photograph a street problem. Fixline suggests what kind of problem it is and where to report it, checks public city data and can draft a report for you to file. This version works in California. It checks for open city reports in San Francisco, Los Angeles and San Diego. Elsewhere it only names the city or county and, for some, links to its page for reporting problems. Where Fixline can't draft a report yet, it says so. Fixline doesn't tell state highways and freeways apart from local streets. Caltrans usually looks after those, not the city or county.",
      ],
    },
    {
      id: 'eligibility',
      heading: 'Who can use Fixline',
      body: ['You must be 13 or older to use Fixline.'],
    },
    {
      id: 'affiliation',
      heading: 'Not affiliated with any city or 311',
      body: [
        'Fixline is not made, run or endorsed by the City and County of San Francisco, the City of Los Angeles, the City of San Diego, any other city or county, or the State of California. It is not part of SF311, MyLA311, Get It Done or any other 311 service. City and service names appear only to tell you where you can file.',
      ],
    },
    {
      id: 'emergencies',
      heading: 'Not for emergencies',
      body: [
        'Fixline is not an emergency service, and no one watches what you send. If anyone is in danger, call 911. Call 911 too for a fire, a gas leak, a downed power line or a crime in progress.',
      ],
    },
    {
      id: 'you-file',
      heading: 'You decide whether to file',
      body: [
        "Fixline never files a report or contacts a city for you. It gives you text to copy and, for some places, a link to the city's or county's page for reporting problems. Whether you file, and what you send, is up to you.",
      ],
    },
    {
      id: 'ai',
      heading: 'Reports drafted by AI',
      body: [
        "Reports marked Written by Claude (AI) are drafted by Claude, an AI made by Anthropic. AI can get facts wrong, misread a photo or leave things out. The suggested category and agency can be wrong too. Before you file, read the report, fix anything that is wrong and remove anything you don't want to send. You are responsible for what you file.",
      ],
    },
    {
      id: 'use',
      heading: 'Acceptable use',
      body: [
        {
          bullets: [
            "Report only real problems that you have seen. Don't file or add false, joke or repeat reports.",
            "Don't put personal information about other people in your note, such as their names, contact details or license plates.",
            'Only send photos you have the right to share. Where you can, keep faces and license plates out of the frame.',
            "Don't use Fixline or the live map to target or harass anyone, or to point at a particular home or person.",
            "Don't try to overload, break or bulk-copy the service, or get around its limits.",
          ],
        },
        'We may remove any map entry, and block use that breaks these rules, without notice.',
      ],
    },
    {
      id: 'content',
      heading: 'Your photos and notes',
      body: [
        'You keep your rights in your photos and notes. You let us use them only to run Fixline for you, as the Privacy Policy describes, including sending them to the companies it lists.',
      ],
    },
    {
      id: 'data',
      heading: 'City data',
      body: [
        "Fixline uses public open data as the cities publish it: San Francisco's 311 Cases on DataSF, Los Angeles's MyLA311 Cases and San Diego's Get It Done requests. City data can be incomplete, late or wrong. Fix times are past averages, not promises. Cities decide what gets fixed and when. No city checks or endorses what Fixline shows.",
      ],
    },
    {
      id: 'names',
      heading: 'Names and trademarks',
      body: [
        "SF311, MyLA311, Get It Done and the names and seals of cities belong to their owners. Fixline uses city and service names only as plain text, to tell you where you can file. Claude and Anthropic are trademarks of Anthropic. Apple, Google, Convex, Expo and other names belong to their owners. Naming them doesn't mean they endorse Fixline.",
        "Fixline's source code is under the MIT License. That license covers the code only. It gives no rights in the Fixline name or logo.",
      ],
    },
    {
      id: 'warranty',
      heading: 'No warranty',
      body: [
        `Fixline is provided "as is" and "as available", without warranties of any kind, express or implied, to the fullest extent the law allows. We don't promise that Fixline is accurate, available or free of errors, that a report reaches the right department, or that anything gets fixed.`,
      ],
    },
    {
      id: 'liability',
      heading: 'Limits on liability',
      body: [
        "To the fullest extent the law allows, we are not liable for any indirect, incidental, special or consequential loss, or for any loss that comes from relying on Fixline, its city data or its reports. Some places don't allow these limits, so they may not apply to you. Nothing in these terms limits rights that the law says can't be limited.",
      ],
    },
    {
      id: 'changes',
      heading: 'Changes and ending',
      body: [
        'If these terms change, we update this page and the date at the top. If you keep using Fixline after that, the new terms apply. We may change or stop Fixline at any time.',
      ],
    },
    {
      id: 'law',
      heading: 'Governing law',
      body: ['California law governs these terms, without regard to its conflict-of-law rules.'],
    },
    {
      id: 'severability',
      heading: 'If part of these terms is invalid',
      body: ['If a court finds any part of these terms unenforceable, the rest of these terms stays in effect.'],
    },
    {
      id: 'contact',
      heading: 'Contact',
      body: [OPERATOR, CONTACT, { links: [CONTACT_LINK] }],
    },
  ],
};
