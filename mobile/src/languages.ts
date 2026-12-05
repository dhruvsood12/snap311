import { getLocales } from 'expo-localization';

export const LANGUAGES = [
  { tag: 'en', label: 'English', name: 'English' },
  { tag: 'es', label: 'Español', name: 'Spanish' },
  { tag: 'zh-Hans', label: '中文', name: 'Simplified Chinese' },
  { tag: 'fil', label: 'Filipino', name: 'Filipino' },
  { tag: 'vi', label: 'Tiếng Việt', name: 'Vietnamese' },
  { tag: 'ru', label: 'Русский', name: 'Russian' },
];

export function languageName(tag: string) {
  return LANGUAGES.find((language) => language.tag === tag)?.name ?? tag;
}

export function deviceLanguage() {
  const code = getLocales()[0]?.languageCode ?? 'en';
  if (code === 'zh') {
    return 'zh-Hans';
  }
  if (code === 'tl') {
    return 'fil';
  }
  return LANGUAGES.some((language) => language.tag === code) ? code : 'en';
}
