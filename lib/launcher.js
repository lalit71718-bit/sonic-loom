'use strict';

// Zero-Hunting Launcher: turns a spoken request into the action to take in another app.
// Nothing here sends a message, places a call or pays. The phone only prepares the action,
// and the shopkeeper taps a button to open it.

const LEX = require('./lexicon');

const WHATSAPP_WORDS = ['bolo', 'batao', 'bata', 'message', 'msg', 'बोलो', 'बताओ', 'संदेश', 'ಹೇಳು', 'சொல்லு', 'చెప్పు', 'सांगा', 'বলো', 'બોલો', 'ਦੱਸੋ', 'പറയൂ', 'ବୋଲ', 'বোলক', 'بولو', 'بتاؤ'];
const MAP_WORDS = ['rasta', 'raasta', 'direction', 'directions', 'navigate', 'navigation', 'map', 'रास्ता', 'रास्ते', 'दिशा', 'मैप', 'ರಸ್ತೆ', 'வழி', 'దారి', 'रस्ता', 'পথ', 'রাস্তা', 'રસ્તો', 'ਰਸਤਾ', 'വഴി', 'ବାଟ', 'راستہ', 'نقشہ'];
const NEAR_WORDS = ['nearest', 'near', 'paas', 'nazdeek', 'nazdik', 'najdik', 'नजदीकी', 'पास', 'सबसे', 'ಹತ್ತಿರ', 'அருகில்', 'దగ్గర', 'जवळचे', 'কাছের', 'নিকটতম', 'નજીક', 'ਨੇੜੇ', 'അടുത്ത', 'نزدیک', 'قریب'];
const SHOW_WORDS = ['dikhao', 'dikhaao', 'batao', 'दिखाओ', 'बताओ', 'dikhaiye', 'दिखाइए', 'जाना', 'jaana', 'jao', 'जाओ'];

// Emergency helplines in India. Each one is called only after the shopkeeper taps.
const HELPLINES = [
  { number: '112', label: 'Emergency (all services)', words: ['emergency', 'madad', 'इमरजेंसी', 'आपातकाल', 'आपत्कालीन', 'ತುರ್ತು', 'அவசர', 'అత్యవసర', 'জরুরি', 'કટોકટી', 'ਐਮਰਜੈਂਸੀ', 'അടിയന്തര', 'ଜରୁରୀ', 'ہنگامی'] },
  { number: '100', label: 'Police', words: ['police', 'pulis', 'पुलिस', 'पोलीस', 'ಪೊಲೀಸ್', 'போலீஸ்', 'పోలీస్', 'পুলিশ', 'પોલીસ', 'ਪੁਲਿਸ', 'പോലീസ്', 'ପୋଲିସ', 'پولیس'] },
  { number: '101', label: 'Fire', words: ['fire', 'aag', 'आग', 'अग्निशमन', 'ಬೆಂಕಿ', 'தீ', 'మంటలు', 'আগুন', 'આગ', 'ਅੱਗ', 'തീ', 'ନିଆଁ', 'آگ'] },
  { number: '108', label: 'Ambulance', words: ['ambulance', 'एंबुलेंस', 'एम्बुलेंस', 'रुग्णवाहिका', 'ಆಂಬುಲೆನ್ಸ್', 'ஆம்புலன்ஸ்', 'అంబులెన్స్', 'অ্যাম্বুলেন্স', 'એમ્બ્યુલન્સ', 'ਐਂਬੂਲੈਂਸ', 'ആംബുലൻസ്', 'ଆମ୍ବୁଲାନ୍ସ', 'ایمبولینس'] },
  { number: '1930', label: 'Cyber crime', words: ['cybercrime', 'cyber', 'ठगी', 'ಸೈಬರ್', 'சைபர்', 'సైబర్', 'সাইবার', 'સાયબર', 'ਸਾਈਬਰ', 'സൈബർ', 'ସାଇବର', 'سائبر'] },
  { number: '1098', label: 'Child helpline', words: ['child', 'bachcha', 'बच्चा', 'बाल', 'ಮಕ್ಕಳ', 'குழந்தை', 'పిల్ల', 'শিশু', 'બાળક', 'ਬੱਚਾ', 'കുട്ടി', 'ଶିଶୁ', 'بچہ'] },
  { number: '181', label: 'Women helpline', words: ['women', 'mahila', 'महिला', 'ಮಹಿಳಾ', 'பெண்', 'మహిళా', 'মহিলা', 'મહિલા', 'ਔਰਤ', 'സ്ത്രീ', 'ମହିଳା', 'خواتین'] },
];

// Government services with their official addresses.
const GOV_SITES = [
  { name: 'IRCTC train booking', url: 'https://www.irctc.co.in', words: ['irctc', 'train', 'ticket', 'ट्रेन', 'रेल', 'ಟ್ರೇನ್', 'ரயில்', 'రైలు', 'ট্ৰেন', 'ટ્રેન', 'ਰੇਲ', 'ട്രെയിൻ', 'ٹرین'] },
  { name: 'DigiLocker', url: 'https://www.digilocker.gov.in', words: ['digilocker', 'digi', 'documents', 'डिजीलॉकर', 'ಡಿಜಿಲಾಕರ್', 'டிஜிலாக்கர்', 'డిజిలాకర్', 'ডিজিলকার', 'ડિજીલોકર', 'ਡਿਜੀਲਾਕਰ', 'ഡിജിലോക്കർ', 'ڈیجی لاکر'] },
  { name: 'Passport Seva', url: 'https://www.passportindia.gov.in', words: ['passport', 'पासपोर्ट', 'ಪಾಸ್‌ಪೋರ್ಟ್', 'கடவுச்சீட்டு', 'పాస్‌పోర్ట్', 'পাসপোর্ট', 'પાસપોર્ટ', 'ਪਾਸਪੋਰਟ', 'പാസ്പോർട്ട്', 'پاسپورٹ'] },
  { name: 'Income Tax e-filing', url: 'https://www.incometax.gov.in', words: ['tax', 'income', 'itr', 'कर', 'आयकर', 'ಆದಾಯ', 'வருமான', 'ఆదాయ', 'আয়কর', 'આવકવેરો', 'ਆਮਦਨ', 'ആദായ', 'ٹیکس'] },
  { name: 'Aadhaar (UIDAI)', url: 'https://uidai.gov.in', words: ['aadhaar', 'aadhar', 'adhar', 'आधार', 'ಆಧಾರ್', 'ஆதார்', 'ఆధార్', 'আধার', 'આધાર', 'ਆਧਾਰ', 'ആധാർ', 'آدھار'] },
];

function tokenize(text) {
  return String(text || '').toLowerCase().replace(/[,।،۔.!?;:]/g, ' ').split(/\s+/).filter(Boolean);
}

// Capital letters for words shown to the user, e.g. 'papa' -> 'Papa', 'indra nagar' -> 'Indra Nagar'.
function titleCase(text) {
  return String(text || '').split(/\s+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
}

function digitsOnly(text) {
  return String(text || '').replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966));
}

// Returns { kind, ... } for a launcher request, or null when the sentence is not one.
function parseLaunch(text) {
  const clean = digitsOnly(text);
  const tokens = tokenize(clean);
  const has = (list) => tokens.some((t) => list.includes(t));

  // 1. A helpline number said out loud, e.g. "1930 pe call lagao"
  const spokenNumber = tokens.find((t) => /^\d{3,4}$/.test(t));
  const helpline = HELPLINES.find((h) => h.number === spokenNumber)
    || HELPLINES.find((h) => has(h.words));
  if (helpline && (spokenNumber || has(['call', 'lagao', 'phone', 'कॉल', 'कॉल', 'फोन', 'लगाओ', 'लगाव', 'कॉल', 'call', 'dial']))) {
    return { kind: 'call', number: helpline.number, label: helpline.label, message: `${helpline.label} (${helpline.number}) ko call karun? Button dabane par dialer khulega.` };
  }

  // 2. A government service, e.g. "IRCTC pe train ticket" or "DigiLocker kholo"
  const gov = GOV_SITES.find((g) => has(g.words));
  if (gov && has(['kholo', 'kholiye', 'open', 'खोलो', 'खोलिए', 'दिखाओ', 'kholna', 'खोल', 'go', 'jao'])) {
    return { kind: 'gov', name: gov.name, url: gov.url, message: `${gov.name} khologen? Button dabane par website khulegi.` };
  }

  // 3. Maps: directions to a place, or the nearest place of a kind
  if (has(MAP_WORDS)) {
    const place = tokens.filter((t) => !MAP_WORDS.includes(t) && !SHOW_WORDS.includes(t) && !NEAR_WORDS.includes(t) && !['ka', 'ke', 'ki', 'ko', 'का', 'के', 'की', 'को', 'hai', 'है', 'se', 'से', 'tak', 'तक', 'mujhe', 'मुझे', 'chahiye', 'चाहिए', 'kaha', 'कहां', 'kahan', 'ಗೆ', 'ಕ್ಕೆ', 'உள்ள'].includes(t)).join(' ');
    if (!place) return null;
    const nearest = has(NEAR_WORDS);
    if (nearest) {
      const url = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}+near+me`;
      return { kind: 'maps', mode: 'nearest', place, url, message: `Sabse nazdeeki ${titleCase(place)} ka rasta dikhayen? Button dabane par Google Maps khulega.` };
    }
    const url = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(place)}&travelmode=driving`;
    return { kind: 'maps', mode: 'directions', place, url, message: `${titleCase(place)} ka rasta dikhayen? Button dabane par Google Maps khulega.` };
  }

  // 4. WhatsApp: "Papa ko bolo main 10 minute mein pahunch raha hoon"
  const verbIndex = tokens.findIndex((t) => WHATSAPP_WORDS.includes(t));
  if (verbIndex > 0) {
    const name = tokens[0];
    const messageWords = tokens.slice(verbIndex + 1);
    if (LEX.MARKERS.includes(name)) return null;
    const message = clean.trim().split(/\s+/).slice(verbIndex + 1).join(' ').trim();
    if (!message) return null;
    return {
      kind: 'whatsapp',
      name: name.trim(),
      text: message,
      message: `${titleCase(name)} ko WhatsApp par ye message bhejun? "${message}". Button dabane par WhatsApp khulega.`,
      messageWords,
    };
  }

  return null;
}

module.exports = { parseLaunch, HELPLINES, GOV_SITES };
