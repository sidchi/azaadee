import type { Catalog } from "./en";

/**
 * Hindi. Written to be short enough for the toolbar (buttons wrap badly at the minimum window width) and
 * to use the words Hindi-language software already teaches readers: खोलें, बंद करें, ज़ूम, पृष्ठ.
 * It has had no review by a native-speaker editor yet; see docs/LANGUAGES.md.
 */
export const hi: Catalog = {
  tagline: "एक मुफ़्त दस्तावेज़ रीडर जो बिना इंटरनेट के चलता है।",
  promiseNoAds: "कोई विज्ञापन नहीं",
  promiseNoAccount: "कोई खाता नहीं",
  promiseOnDevice: "आपके दस्तावेज़ आपके डिवाइस पर ही रहते हैं",
  openPdf: "PDF खोलें",
  dragHint: "या किसी PDF को इस विंडो पर खींचकर छोड़ें",
  desktopOnly: "फ़ाइलें खोलने के लिए डेस्कटॉप ऐप चलाएँ।",
  opening: "खोल रहे हैं…",
  dropToOpen: "PDF खोलने के लिए उसे यहाँ छोड़ें",
  language: "भाषा",

  recent: "हाल के दस्तावेज़",
  recentPage: (page, pageCount) => `पृष्ठ ${String(page)} / ${String(pageCount)}`,
  removeRecent: (name) => `${name} को हाल के दस्तावेज़ों से हटाएँ`,
  clearHistoryGroup: "इतिहास साफ़ करें",
  clearHistoryPrompt: "सभी हाल के दस्तावेज़ और उनमें आपकी पढ़ने की जगह भूल जाएँ? आपकी फ़ाइलें नहीं हटेंगी।",
  clearHistoryConfirm: "इतिहास साफ़ करें",
  clearHistoryStart: "इतिहास साफ़ करें…",
  cancel: "रद्द करें",
  removeRecentFailed: "वह दस्तावेज़ सूची से हटाया नहीं जा सका। दोबारा कोशिश करें।",
  clearHistoryFailed: "इतिहास साफ़ नहीं किया जा सका। दोबारा कोशिश करें।",

  close: "बंद करें",
  open: "खोलें…",
  thumbnails: "थंबनेल",
  outline: "रूपरेखा",
  search: "खोजें",
  zoomGroup: "ज़ूम",
  zoomOut: "ज़ूम घटाएँ",
  zoomIn: "ज़ूम बढ़ाएँ",
  zoomMode: "ज़ूम का तरीका",
  currentZoom: "मौजूदा ज़ूम",
  zoomAuto: "स्वचालित",
  zoomFitWidth: "चौड़ाई के अनुसार",
  zoomFitPage: "पूरा पृष्ठ",
  zoomActual: "वास्तविक आकार",
  pagesNav: "पृष्ठ",
  previousPage: "पिछला पृष्ठ",
  nextPage: "अगला पृष्ठ",
  pageNumber: "पृष्ठ संख्या",
  ofPageCount: (pageCount) => ` / ${String(pageCount)}`,
  documentPages: "दस्तावेज़ के पृष्ठ",

  pageLabel: (page, pageCount) => `पृष्ठ ${String(page)} / ${String(pageCount)}`,
  goToPage: (page) => `पृष्ठ ${String(page)} पर जाएँ`,
  outlineEntry: (title, page) => `${title} (पृष्ठ ${String(page)})`,

  searchInDocument: "दस्तावेज़ में खोजें",
  findPlaceholder: "दस्तावेज़ में खोजें",
  searchResult: "खोज का नतीजा",
  previousMatch: "पिछला परिणाम",
  nextMatch: "अगला परिणाम",
  closeSearch: "खोज बंद करें",
  noMatches: "कोई परिणाम नहीं",
  searchingProgress: (searched, pageCount) =>
    `खोज रहे हैं… ${String(pageCount)} में से ${String(searched)} पृष्ठ`,
  matchPosition: (position, total, truncated) =>
    `${String(total)}${truncated ? "+" : ""} में से ${String(position)}`,
  stillSearching: (position) => `${position} · खोज जारी है…`,

  thatFile: "वह फ़ाइल",
  quoted: (name) => `“${name}”`,
  errorPassword: (file) => `${file} पासवर्ड से सुरक्षित है। पासवर्ड वाली PDF अभी नहीं खोली जा सकतीं।`,
  errorCorrupt: (file) =>
    `${file} क्षतिग्रस्त है और दिखाई नहीं जा सकती। उसे दोबारा डाउनलोड या कॉपी करके देखें।`,
  errorNotPdf: (file) => `${file} PDF नहीं है।`,
  errorTooLarge: (file, limitMegabytes) =>
    `${file} बहुत बड़ी है। सीमा ${String(limitMegabytes)} MB है।`,
  errorNotAFile: "केवल फ़ाइलें खोली जा सकती हैं, फ़ोल्डर नहीं।",
  errorUnreadable: (file) => `${file} पढ़ी नहीं जा सकी। देखें कि वह अब भी मौजूद है और आप उसे खोल सकते हैं।`,
  errorUnknown: (file) => `${file} खोली नहीं जा सकी।`,
};
