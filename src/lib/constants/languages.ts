/** Languages a trainer can say they work in, by code. Projects ask for these same codes. */
export const LANGUAGES = [
  ["en", "English"], ["sw", "Swahili"], ["fr", "French"], ["ar", "Arabic"], ["am", "Amharic"], ["ha", "Hausa"], ["yo", "Yoruba"], ["ig", "Igbo"], ["zu", "Zulu"], ["xh", "Xhosa"], ["af", "Afrikaans"], ["so", "Somali"], ["rw", "Kinyarwanda"], ["lg", "Luganda"], ["luo", "Dholuo"], ["ki", "Kikuyu"],
  ["es", "Spanish"], ["pt", "Portuguese"], ["de", "German"], ["it", "Italian"], ["nl", "Dutch"], ["pl", "Polish"], ["uk", "Ukrainian"], ["ru", "Russian"], ["tr", "Turkish"], ["el", "Greek"], ["he", "Hebrew"], ["fa", "Persian"], ["ur", "Urdu"], ["hi", "Hindi"], ["bn", "Bengali"], ["pa", "Punjabi"], ["ta", "Tamil"], ["te", "Telugu"], ["zh", "Chinese"], ["ja", "Japanese"], ["ko", "Korean"], ["vi", "Vietnamese"], ["th", "Thai"], ["id", "Indonesian"], ["ms", "Malay"], ["tl", "Filipino"],
] as const;
export const LANGUAGE_CODES: readonly string[] = LANGUAGES.map(([code]) => code);
export const languageName = (code: string) => LANGUAGES.find(([c]) => c === code.toLowerCase())?.[1] ?? code.toUpperCase();
