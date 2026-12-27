import { useEffect } from 'react';

export interface SupportedLanguage {
  code: string;
  name: string;
  nativeName: string;
  region: 'India' | 'International';
  dir?: 'ltr' | 'rtl';
}

export const SUPPORTED_LANGUAGES: SupportedLanguage[] = [
  // Default Global English
  { code: 'en', name: 'English', nativeName: 'English', region: 'International', dir: 'ltr' },

  // 12 Major Indian Languages
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी', region: 'India', dir: 'ltr' },
  { code: 'bn', name: 'Bengali', nativeName: 'বাংলা', region: 'India', dir: 'ltr' },
  { code: 'mr', name: 'Marathi', nativeName: 'मराठी', region: 'India', dir: 'ltr' },
  { code: 'te', name: 'Telugu', nativeName: 'తెలుగు', region: 'India', dir: 'ltr' },
  { code: 'ta', name: 'Tamil', nativeName: 'தமிழ்', region: 'India', dir: 'ltr' },
  { code: 'gu', name: 'Gujarati', nativeName: 'ગુજરાતી', region: 'India', dir: 'ltr' },
  { code: 'ur', name: 'Urdu', nativeName: 'اردو', region: 'India', dir: 'rtl' },
  { code: 'kn', name: 'Kannada', nativeName: 'ಕನ್ನಡ', region: 'India', dir: 'ltr' },
  { code: 'or', name: 'Odia', nativeName: 'ଓଡ଼ିଆ', region: 'India', dir: 'ltr' },
  { code: 'ml', name: 'Malayalam', nativeName: 'മലയാളം', region: 'India', dir: 'ltr' },
  { code: 'pa', name: 'Punjabi', nativeName: 'ਪੰਜਾਬੀ', region: 'India', dir: 'ltr' },
  { code: 'as', name: 'Assamese', nativeName: 'অসমীয়া', region: 'India', dir: 'ltr' },

  // Major International Languages
  { code: 'zh', name: 'Chinese', nativeName: '简体中文', region: 'International', dir: 'ltr' },
  { code: 'es', name: 'Spanish', nativeName: 'Español', region: 'International', dir: 'ltr' },
  { code: 'fr', name: 'French', nativeName: 'Français', region: 'International', dir: 'ltr' },
  { code: 'ar', name: 'Arabic', nativeName: 'العربية', region: 'International', dir: 'rtl' },
  { code: 'fa', name: 'Persian', nativeName: 'فارسی', region: 'International', dir: 'rtl' },
  { code: 'de', name: 'German', nativeName: 'Deutsch', region: 'International', dir: 'ltr' },
  { code: 'ja', name: 'Japanese', nativeName: '日本語', region: 'International', dir: 'ltr' },
  { code: 'ru', name: 'Russian', nativeName: 'Русский', region: 'International', dir: 'ltr' },
  { code: 'it', name: 'Italian', nativeName: 'Italiano', region: 'International', dir: 'ltr' },
  { code: 'pt', name: 'Portuguese', nativeName: 'Português', region: 'International', dir: 'ltr' },
];

export const TRANSLATION_DICTIONARY: Record<string, Record<string, string>> = {
  // Navigation
  'nav.dashboard': {
    en: 'Dashboard',
    hi: 'डैशबोर्ड',
    bn: 'ড্যাশবোর্ড',
    mr: 'डॅशबोर्ड',
    te: 'డాష్‌బోర్డ్',
    ta: 'டாஷ்போர்டு',
    gu: 'ડેશબોર્ડ',
    ur: 'ڈیش بورڈ',
    kn: 'ಡ್ಯಾಶ್‌ಬೋರ್ಡ್',
    or: 'ଡ୍ୟାସବୋର୍ଡ',
    ml: 'ഡാഷ്‌ബോർഡ്',
    pa: 'ਡੈਸ਼ਬੋਰਡ',
    as: 'ডেশ্বৰ্ড',
    zh: '仪表盘',
    es: 'Panel Principal',
    fr: 'Tableau de bord',
    ar: 'لوحة التحكم',
    fa: 'داشبورد',
    de: 'Dashboard',
    ja: 'ダッシュボード',
  },
  'nav.invoices': {
    en: 'Invoicing Suite',
    hi: 'बिल व इनवॉइस',
    bn: 'ইনভয়েস স্যুট',
    mr: 'इनव्हॉइसिंग सूट',
    te: 'ఇన్వాయిస్ల విభాగం',
    ta: 'விலைப்பட்டியல்',
    gu: 'ઇન્વૉઇસિંગ સ્યુટ',
    ur: 'انوائسنگ سویٹ',
    kn: 'ಇನ್‌ವಾಯ್ಸ್ ಸೂಟ್',
    or: 'ଇନଭଏସିଂ ସୁଟ୍',
    ml: 'ഇൻവോയ്സ് സ്യൂട്ട്',
    pa: 'ਇਨਵੌਇਸਿੰਗ ਸੂਟ',
    as: 'ইনভয়েচ চ্যুট',
    zh: '发票结算',
    es: 'Facturación Digital',
    fr: 'Facturation',
    ar: 'الفواتير الرقمية',
    fa: 'صدور فاکتور',
    de: 'Rechnungsverwaltung',
    ja: '請求書システム',
  },
  'nav.markets': {
    en: 'World Markets',
    hi: 'वैश्विक बाजार',
    bn: 'বিশ্ব বাজার',
    mr: 'जागतिक बाजार',
    te: 'గ్లోబల్ మార్కెట్లు',
    ta: 'உலக சந்தைகள்',
    gu: 'વૈશ્વિક બજારો',
    ur: 'عالمی منڈیاں',
    kn: 'ಜಾಗತಿಕ ಮಾರುಕಟ್ಟೆಗಳು',
    or: 'ବିଶ୍ୱ ବଜାର',
    ml: 'ആഗോള വിപണികൾ',
    pa: 'ਵਿਸ਼ਵ ਬਾਜ਼ਾਰ',
    as: 'বিশ্ব বজাৰ',
    zh: '全球市场',
    es: 'Mercados Globales',
    fr: 'Marchés Mondiaux',
    ar: 'الأسواق العالمية',
    fa: 'بازارهای جهانی',
    de: 'Weltmärkte',
    ja: '世界市場',
  },
  'nav.ai_advisor': {
    en: 'Financial AI',
    hi: 'वित्तीय एआई',
    bn: 'আর্থিক এআই',
    mr: 'आर्थिक एआय',
    te: 'ఫైనాన్షియల్ ఏఐ',
    ta: 'நிதி ஏஐ',
    gu: 'નાણાકીય એઆઈ',
    ur: 'مالیاتی اے آئی',
    kn: 'ಆರ್ಥಿಕ ಎಐ',
    or: 'ଆର୍ଥିକ ଏଆଇ',
    ml: 'ഫിനാൻഷ്യൽ എഐ',
    pa: 'ਵਿੱਤੀ ਏਆਈ',
    as: 'বিত্তীয় এআই',
    zh: '金融AI助手',
    es: 'IA Financiera',
    fr: 'IA Financière',
    ar: 'الذكاء المالي',
    fa: 'هوش مالی',
    de: 'Finanz-KI',
    ja: 'ファイナンシャルAI',
  },
  'nav.settings': {
    en: 'Settings',
    hi: 'सेटिंग्स',
    bn: 'সেটিংস',
    mr: 'सेटिंग्ज',
    te: 'సెట్టింగ్‌లు',
    ta: 'அமைப்புகள்',
    gu: 'સેટિંગ્સ',
    ur: 'ترتیبات',
    kn: 'ಸೆಟ್ಟಿಂಗ್‌ಗಳು',
    or: 'ସେଟିଙ୍ଗ୍ସ',
    ml: 'ക്രമീകരണങ്ങൾ',
    pa: 'ਸੈਟਿੰਗਾਂ',
    as: 'ছেটিংছ',
    zh: '系统设置',
    es: 'Configuración',
    fr: 'Paramètres',
    ar: 'الإعدادات',
    fa: 'تنظیمات',
    de: 'Einstellungen',
    ja: '設定',
  },

  // Common Actions & Headers
  'action.search': {
    en: 'Search',
    hi: 'खोजें',
    bn: 'অনুসন্ধান',
    mr: 'शोधा',
    te: 'శోధించండి',
    ta: 'தேடுங்கள்',
    gu: 'શોધો',
    ur: 'تلاش کریں',
    kn: 'ಹುಡುಕಿ',
    or: 'ଖୋଜନ୍ତୁ',
    ml: 'തിരയുക',
    pa: 'ਖੋਜੋ',
    as: 'সন্ধান কৰক',
    zh: '搜索',
    es: 'Buscar',
    fr: 'Rechercher',
    ar: 'بحث',
    fa: 'جستجو',
    de: 'Suchen',
    ja: '検索',
  },
  'action.save': {
    en: 'Save',
    hi: 'सुरक्षित करें',
    bn: 'সংরক্ষণ',
    mr: 'जतन करा',
    te: 'భద్రపరచు',
    ta: 'சேமி',
    gu: 'સાચવો',
    ur: 'محفوظ کریں',
    kn: 'ಉಳಿಸಿ',
    or: 'ସାଇତନ୍ତୁ',
    ml: 'സേവ് ചെയ്യുക',
    pa: 'ਸੰਭਾਲੋ',
    as: 'সংৰক্ষণ কৰক',
    zh: '保存',
    es: 'Guardar',
    fr: 'Enregistrer',
    ar: 'حفظ',
    fa: 'ذخیره',
    de: 'Speichern',
    ja: '保存',
  },
  'action.close': {
    en: 'Close',
    hi: 'बंद करें',
    bn: 'বন্ধ করুন',
    mr: 'बंद करा',
    te: 'మూసివేయి',
    ta: 'மூடுக',
    gu: 'બંધ કરો',
    ur: 'بند کریں',
    kn: 'ಮುಚ್ಚಿ',
    or: 'ବନ୍ଦ କରନ୍ତୁ',
    ml: 'അടയ്ക്കുക',
    pa: 'ਬੰਦ ਕਰੋ',
    as: 'বন্ধ কৰক',
    zh: '关闭',
    es: 'Cerrar',
    fr: 'Fermer',
    ar: 'إغلاق',
    fa: 'بستن',
    de: 'Schließen',
    ja: '閉じる',
  },

  // Financial Metrics
  'metric.total_revenue': {
    en: 'Total Invoiced Revenue',
    hi: 'कुल इनवॉइस राजस्व',
    bn: 'মোট চালান রাজস্ব',
    mr: 'एकूण इनव्हॉइस महसूल',
    te: 'మొత్తం ఇన్వాయిస్ ఆదాయం',
    ta: 'மொத்த வருவாய்',
    gu: 'કુલ ઇનવોઇસ આવક',
    ur: 'کل انوائس شدہ آمدنی',
    kn: 'ಒಟ್ಟು ಸರಕುಪಟ್ಟಿ ಆದಾಯ',
    or: 'ମୋଟ ଇନଭଏସ ଆୟ',
    ml: 'ആകെ വരുമാനം',
    pa: 'ਕੁੱਲ ਇਨਵੌਇਸ ਮਾਲੀਆ',
    as: 'মুঠ ইনভয়েচ ৰাজহ',
    zh: '已开票总收入',
    es: 'Ingresos Facturados Totales',
    fr: 'Revenu Total Facturé',
    ar: 'إجمالي الإيرادات المفوترة',
    fa: 'مجموع درآمد فاکتور شده',
    de: 'Gesamter Rechnungsbetrag',
    ja: '総請求収益',
  },
  'metric.active_portfolio': {
    en: 'Live Portfolio Value',
    hi: 'सक्रिय पोर्टफोलियो मूल्य',
    bn: 'লাইভ পোর্টফোলিও মূল্য',
    mr: 'थेट पोर्टफोलिओ मूल्य',
    te: 'లైవ్ పోర్ట్‌ఫోలియో విలువ',
    ta: 'நேரலை போர்ட்ஃபோலியோ மதிப்பு',
    gu: 'લાઇવ પોર્ટફોલિયો મૂલ્ય',
    ur: 'لائیو پورٹ فولیو ویلیو',
    kn: 'ಲೈವ್ ಪೋರ್ಟ್‌ಫೋಲಿಯೋ ಮೌಲ್ಯ',
    or: 'ଲାଇଭ ପୋର୍ଟଫୋଲିଓ ମୂଲ୍ୟ',
    ml: 'തത്സമയ പോർട്ട്ഫോളിയോ മൂല്യം',
    pa: 'ਲਾਈਵ ਪੋਰਟਫੋਲੀਓ ਮੁੱਲ',
    as: 'পৰ্টফলিঅ’ মূল্য',
    zh: '实时投资组合价值',
    es: 'Valor de Portafolio en Vivo',
    fr: 'Valeur du Portefeuille en Direct',
    ar: 'قيمة المحفظة الحية',
    fa: 'ارزش سبد سهام',
    de: 'Portfolio-Livewert',
    ja: 'リアルタイム資産評価額',
  },
  'metric.pinned_assets': {
    en: 'Pinned Assets',
    hi: 'ट्रैक की गई संपत्तियां',
    bn: 'ট্র্যাক করা সম্পদ',
    mr: 'ट्रॅक केलेली मालमत्ता',
    te: 'ట్రాక్ చేసిన ఆస్తులు',
    ta: 'கண்காணிக்கப்படும் சொத்துக்கள்',
    gu: 'ટ્રેક કરેલી સંપત્તિ',
    ur: 'ٹریک شدہ اثاثے',
    kn: 'ಟ್ರ್ಯಾಕ್ ಮಾಡಿದ ಆಸ್ತಿಗಳು',
    or: 'ଟ୍ରାକ ହୋଇଥିବା ସମ୍ପତ୍ତି',
    ml: 'ട്രാക്ക് ചെയ്ത ആസ്തികൾ',
    pa: 'ਟਰੈਕ ਕੀਤੀਆਂ ਸੰਪਤੀਆਂ',
    as: 'ট্ৰেক কৰা সম্পত্তি',
    zh: '自选资产',
    es: 'Activos Rastreados',
    fr: 'Actifs Suivis',
    ar: 'الأصول المتابعة',
    fa: 'دارایی‌های ردیابی‌شده',
    de: 'Beobachtete Werte',
    ja: '注目資産',
  },

  // Stock & Company Details
  'market.stock_exchanges': {
    en: 'Global Stock Exchanges',
    hi: 'वैश्विक शेयर बाजार',
    bn: 'গ্লোবাল স্টক এক্সচেঞ্জ',
    mr: 'जागतिक शेअर बाजार',
    te: 'గ్లోబల్ స్టాక్ ఎక్స్ఛేంజీలు',
    ta: 'உலகளாவிய பங்குச் சந்தைகள்',
    gu: 'ગ્લોબલ સ્ટોક એક્સચેન્જ',
    ur: 'عالمی اسٹاک ایکسچینجز',
    kn: 'ಜಾಗತಿಕ ಷೇರು ವಿನಿಮಯ ಕೇಂದ್ರಗಳು',
    or: 'ବିଶ୍ୱ ଷ୍ଟକ ଏକ୍ସଚେଞ୍ଜ',
    ml: 'ആഗോള സ്റ്റോക്ക് എക്സ്ചേഞ്ചുകൾ',
    pa: 'ਗਲੋਬਲ ਸਟਾਕ ਐਕਸਚੇਂਜ',
    as: 'বিশ্ব ষ্টক এক্সচেঞ্জ',
    zh: '全球证券交易所',
    es: 'Bolsas de Valores Globales',
    fr: 'Bourses Mondiales',
    ar: 'أسواق المال العالمية',
    fa: 'بورس‌های جهانی',
    de: 'Globale Wertpapierbörsen',
    ja: '世界の証券取引所',
  },
  'market.news_wire': {
    en: 'Financial News Wire',
    hi: 'वित्तीय समाचार वायर',
    bn: 'আর্থিক সংবাদ ওয়্যার',
    mr: 'आर्थिक वृत्त वाहिनी',
    te: 'ఆర్థిక వార్తల వైర్',
    ta: 'நிதிச் செய்தி தொகுப்பு',
    gu: 'નાણાકીय સમાચાર વાયર',
    ur: 'مالیاتی خبروں کی تار',
    kn: 'ಆರ್ಥಿಕ ಸುದ್ದಿ ತಂತಿ',
    or: 'ଆର୍ଥିକ ସମ୍ବାଦ ତାର',
    ml: 'സാമ്പത്തിക വാർത്താ വയർ',
    pa: 'ਵਿੱਤੀ ਖ਼ਬਰਾਂ',
    as: 'বিত্তীয় বাতৰি',
    zh: '财经新闻快讯',
    es: 'Noticias Financieras',
    fr: 'Fil d’Actualités Financières',
    ar: 'شريط الأخبار المالية',
    fa: 'اخبار زنده مالی',
    de: 'Finanznachrichten-Ticker',
    ja: '金融ニュース速報',
  },
  'nav.scanner_bills': {
    en: 'Scanner & Bills',
    hi: 'स्कैनर व बिल',
    bn: 'স্ক্যানার ও বিল',
    mr: 'स्कॅनर व बिले',
    te: 'స్కానర్ & బిల్లులు',
    ta: 'ஸ்கேனர் & பில்கள்',
    gu: 'સ્કેનર અને બિલો',
    ur: 'اسکینر اور بل',
    kn: 'ಸ್ಕ್ಯಾನರ್ ಮತ್ತು ಬಿಲ್‌ಗಳು',
    or: 'ସ୍କାନର ଓ ବିଲ୍',
    ml: 'സ്കാനറും ബില്ലുകളും',
    pa: 'ਸਕੈਨਰ ਅਤੇ ਬਿੱਲ',
    as: 'স্কেনাৰ আৰু বিল',
    zh: '扫描与账单',
    es: 'Escáner y Facturas',
    fr: 'Scanner & Factures',
    ar: 'الماسح الضوئي والفواتير',
    fa: 'اسکنر و قبوض',
    de: 'Scanner & Rechnungen',
    ja: 'スキャナーと請求書',
  },
  'nav.vision_board': {
    en: 'Vision Board',
    hi: 'विज़न बोर्ड',
    bn: 'ভিশন বোর্ড',
    mr: 'व्हिजन बोर्ड',
    te: 'విజన్ బోర్డ్',
    ta: 'விஷன் போர்டு',
    gu: 'વિઝન બોર્ડ',
    ur: 'ویژن بورڈ',
    kn: 'ವಿಷನ್ ಬೋರ್ಡ್',
    or: 'ଭିଜନ ବୋର୍ଡ',
    ml: 'വിഷൻ ബോർഡ്',
    pa: 'ਵਿਜ਼ਨ ਬੋਰਡ',
    as: 'ভিজন ব’ৰ্ড',
    zh: '愿景板',
    es: 'Tablero de Visión',
    fr: 'Tableau de Vision',
    ar: 'لوحة الأهداف',
    fa: 'تابلوی چشم‌انداز',
    de: 'Vision Board',
    ja: 'ビジョンボード',
  },
  'nav.profile': {
    en: 'Profile & Account',
    hi: 'प्रोफ़ाइल व खाता',
    bn: 'প্রোফাইল ও অ্যাকাউন্ট',
    mr: 'प्रोफाइल आणि खाते',
    te: 'ప్రొఫైల్ & ఖాతా',
    ta: 'சுயவிவரம் & கணக்கு',
    gu: 'પ્રોફાઇલ અને એકાઉન્ટ',
    ur: 'پروفائل اور اکاؤنٹ',
    kn: 'ಪ್ರೊಫೈಲ್ ಮತ್ತು ಖಾತೆ',
    or: 'ପ୍ରୋଫାଇଲ୍ ଏବଂ ଖାତା',
    ml: 'പ്രൊഫൈലും അക്കൗണ്ടും',
    pa: 'ਪ੍ਰੋਫਾਈਲ ਅਤੇ ਖਾਤਾ',
    as: 'প্ৰফাইল আৰু একাউণ্ট',
    zh: '个人资料与账户',
    es: 'Perfil y Cuenta',
    fr: 'Profil & Compte',
    ar: 'الملف الشخصي والحساب',
    fa: 'پروفایل و حساب',
    de: 'Profil & Konto',
    ja: 'プロフィールとアカウント',
  },
  'nav.settings_compliance': {
    en: 'Settings & Compliance',
    hi: 'सेटिंग्स व अनुपालन',
    bn: 'সেটিংস ও সম্মতি',
    mr: 'सेटिंग्ज आणि अनुपालन',
    te: 'సెట్టింగ్‌లు & వర్తింపు',
    ta: 'அமைப்புகள் & இணக்கம்',
    gu: 'સેટિંગ્સ અને પાલન',
    ur: 'ترتیبات اور تعمیل',
    kn: 'ಸೆಟ್ಟಿಂಗ್‌ಗಳು ಮತ್ತು ಅನುಸರಣೆ',
    or: 'ସେଟିଙ୍ଗ୍ସ ଓ ଅନୁପାଳନ',
    ml: 'ക്രമീകരണങ്ങളും അനുസരണയും',
    pa: 'ਸੈਟਿੰਗਾਂ ਅਤੇ ਪਾਲਣਾ',
    as: 'ছেটিংছ আৰু অনুপালন',
    zh: '设置与合规',
    es: 'Configuración y Cumplimiento',
    fr: 'Paramètres & Conformité',
    ar: 'الإعدادات والامتثال',
    fa: 'تنظیمات و انطباق',
    de: 'Einstellungen & Compliance',
    ja: '設定とコンプライアンス',
  },
  // Vision Board
  'vision.title': {
    en: 'Vision Board',
    hi: 'विज़न बोर्ड',
    bn: 'ভিশন বোর্ড',
    mr: 'व्हिजन बोर्ड',
    te: 'విజన్ బోర్డ్',
    ta: 'விஷன் போர்டு',
    gu: 'વિઝન બોર્ડ',
    ur: 'ویژن بورڈ',
    kn: 'ವಿಷನ್ ಬೋರ್ಡ್',
    or: 'ଭିଜନ ବୋର୍ଡ',
    ml: 'വിഷൻ ബോർഡ്',
    pa: 'ਵਿਜ਼ਨ ਬੋਰਡ',
    as: 'ভিজন ব’ৰ্ড',
    zh: '愿景板',
    es: 'Tablero de Visión',
    fr: 'Tableau de Vision',
    ar: 'لوحة الأهداف',
    fa: 'تابلوی چشم‌انداز',
    de: 'Vision Board',
    ja: 'ビジョンボード',
  },
  'vision.subtitle': {
    en: 'Manifest your wealth milestones and architectural aspirations with generative AI.',
    hi: 'जेनेरेटिव एआई के साथ अपने वित्तीय मील के पत्थर और आकांक्षाओं को साकार करें।',
    bn: 'জেনারেটিভ এআই দিয়ে আপনার আর্থিক মাইলফলক ও লক্ষ্য বাস্তবায়ন করুন।',
    mr: 'जनरेटिव्ह एआयच्या सहाय्याने तुमचे आर्थिक टप्पे आणि आकांक्षा साकार करा.',
    te: 'జనరేటివ్ AIతో మీ సంపద మైలురాళ్ళు మరియు ఆకాంక్షలను వ్యక్తపరచండి.',
    ta: 'ஜெனரேட்டிவ் AI மூலம் உங்கள் நிதி மைல்கற்கள் மற்றும் விருப்பங்களை வெளிப்படுத்துங்கள்.',
    gu: 'જનરેટિવ AI વડે તમારા સંપત્તિના લક્ષ્યો અને આકાંક્ષાઓને સાકાર કરો.',
    ur: 'جنریٹو اے آئی کے ساتھ اپنے مالیاتی اہداف اور خواہشات کو پورا کریں۔',
    kn: 'ಜನರೇಟಿವ್ AI ನೊಂದಿಗೆ ನಿಮ್ಮ ಸಂಪತ್ತಿನ ಮೈಲಿಗಲ್ಲುಗಳನ್ನು ಪ್ರಕಟಿಸಿ.',
    or: 'ଜେନେରେଟିଭ୍ AI ସହିତ ଆପଣଙ୍କର ଆର୍ଥିକ ଲକ୍ଷ୍ୟ ପୂରଣ କରନ୍ତୁ |',
    ml: 'ജനറേറ്റീവ് AI ഉപയോഗിച്ച് നിങ്ങളുടെ സാമ്പത്തിക നാഴികക്കല്ലുകൾ സാക്ഷാത്കരിക്കുക.',
    pa: 'ਜਨਰੇਟਿਵ AI ਨਾਲ ਆਪਣੇ ਵਿੱਤੀ ਟੀਚਿਆਂ ਨੂੰ ਸਾਕਾਰ ਕਰੋ।',
    as: 'জেনারেটিভ এআইৰ সৈতে আপোনাৰ বিত্তীয় মাইলৰ খুঁটিসমূহ বাস্তৱায়িত কৰক।',
    zh: '借助生成式AI勾勒并实现您的财富蓝图与生活目标。',
    es: 'Materialice sus metas financieras y aspiraciones de vida con inteligencia artificial.',
    fr: 'Concrétisez vos objectifs financiers et de vie grâce à l’IA générative.',
    ar: 'حقق أهدافك المالية وطموحاتك المستقبلية عبر الذكاء الاصطناعي التوليدي.',
    fa: 'اهداف مالی و آرزوهای زندگی خود را با هوش مصنوعی مولد محقق کنید.',
    de: 'Verwirklichen Sie Ihre finanziellen Meilensteine mit generativer KI.',
    ja: '生成AIであなたの資産目標と理想のライフスタイルを可視化します。',
  },
  'vision.placeholder': {
    en: 'Describe your financial aspiration or pick an idea below...',
    hi: 'अपनी वित्तीय आकांक्षा का वर्णन करें या नीचे से चुनें...',
    bn: 'আপনার আর্থিক আকাঙ্ক্ষা বর্ণনা করুন বা নিচে থেকে একটি ধারণা বেছে নিন...',
    mr: 'तुमची आर्थिक आकांक्षा वर्णन करा किंवा खालील कल्पना निवडा...',
    te: 'మీ ఆర్థిక ఆకాంక్షను వివరించండి లేదా ఆలోచనను ఎంచుకోండి...',
    ta: 'உங்கள் நிதி விருப்பத்தை விவரிக்கவும் அல்லது யோசனையைத் தேர்ந்தெடுக்கவும்...',
    gu: 'તમારી નાણાકીય આકાંક્ષાનું વર્ણન કરો અથવા વિચાર પસંદ કરો...',
    ur: 'اپنی مالی خواہش بیان کریں یا نیچے سے آئیڈیا منتخب کریں...',
    kn: 'ನಿಮ್ಮ ಆರ್ಥಿಕ ಆಕಾಂಕ್ಷೆಯನ್ನು ವಿವರಿಸಿ ಅಥವಾ ಕಲ್ಪನೆಯನ್ನು ಆರಿಸಿ...',
    or: 'ଆପଣଙ୍କର ଆର୍ଥିକ ଆକାଂକ୍ଷା ବର୍ଣ୍ଣନା କରନ୍ତୁ କିମ୍ବା ଧାରଣା ବାଛନ୍ତୁ...',
    ml: 'നിങ്ങളുടെ സാമ്പത്തിക അഭിലാഷം വിവരിക്കുക അല്ലെങ്കിൽ ആശയം തിരഞ്ഞെടുക്കുക...',
    pa: 'ਆਪਣੀ ਵਿੱਤੀ ਇੱਛਾ ਦਾ ਵਰਣਨ ਕਰੋ ਜਾਂ ਹੇਠਾਂ ਦਿੱਤੇ ਵਿਚਾਰ ਚੁਣੋ...',
    as: 'আপোনাৰ বিত্তীয় আশা বৰ্ণনা কৰক বা তলৰ পৰা এটা ধাৰণা বাছক...',
    zh: '描述您的财富愿景或从下方灵感中选择...',
    es: 'Describa su aspiración financiera o elija una idea...',
    fr: 'Décrivez votre objectif financier ou choisissez une idée...',
    ar: 'صف طموحك المالي أو اختر فكرة من الأدنى...',
    fa: 'آرزوی مالی خود را بنویسید یا ایده‌ای انتخاب کنید...',
    de: 'Beschreiben Sie Ihr finanzielles Ziel oder wählen Sie eine Idee...',
    ja: 'あなたの資産目標を入力するか、下のアイデアを選択してください...',
  },
  'vision.generate_btn': {
    en: 'Generate Vision',
    hi: 'विज़न बनाएं',
    bn: 'ভিশন তৈরি করুন',
    mr: 'व्हिजन तयार करा',
    te: 'విజన్ సృష్టించండి',
    ta: 'விஷன் உருவாக்கு',
    gu: 'વિઝન બનાવો',
    ur: 'ویژن بنائیں',
    kn: 'ವಿಷನ್ ರಚಿಸಿ',
    or: 'ଭିଜନ ତିଆରି କରନ୍ତୁ',
    ml: 'വിഷൻ സൃഷ്ടിക്കുക',
    pa: 'ਵਿਜ਼ਨ ਬਣਾਓ',
    as: 'ভিজন সৃষ্টি কৰক',
    zh: '生成愿景图',
    es: 'Generar Visión',
    fr: 'Générer la Vision',
    ar: 'توليد الرؤية',
    fa: 'ایجاد چشم‌انداز',
    de: 'Vision generieren',
    ja: 'ビジョンを生成',
  },
  'vision.enhance_btn': {
    en: 'Enhance Prompt',
    hi: 'प्रॉम्प्ट सुधारें',
    bn: 'প্রম্পট উন্নত করুন',
    mr: 'प्रॉम्प्ट सुधारा',
    te: 'ప్రాంప్ట్ మెరుగుపరచండి',
    ta: 'ப்ராம்ப்ட் மேம்படுத்து',
    gu: 'પ્રોમ્પ્ટ સુધારો',
    ur: 'پرامپٹ بہتر کریں',
    kn: 'ಪ್ರಾಮ್ಪ್ಟ್ ಸುಧಾರಿಸಿ',
    or: 'ପ୍ରମ୍ପ୍ଟ ଉନ୍ନତ କରନ୍ତୁ',
    ml: 'പ്രോംപ്റ്റ് മെച്ചപ്പെടുത്തുക',
    pa: 'ਪ੍ਰੋਂਪਟ ਸੁਧਾਰੋ',
    as: 'প্ৰম্প্ট উন্নত কৰক',
    zh: '智能润色',
    es: 'Mejorar Prompt',
    fr: 'Enrichir le Prompt',
    ar: 'تحسين النص',
    fa: 'بهبود پرامپت',
    de: 'Prompt optimieren',
    ja: 'プロンプト改善',
  },
  'vision.saved_title': {
    en: 'Your Financial Manifestations',
    hi: 'आपके वित्तीय लक्ष्य',
    bn: 'আপনার আর্থিক লক্ষ্যসমূহ',
    mr: 'तुमची आर्थिक उद्दिष्टे',
    te: 'మీ ఆర్థిక వ్యక్తీకరణలు',
    ta: 'உங்கள் நிதி வெளிப்பாடுகள்',
    gu: 'તમારા નાણાકીય લક્ષ્યો',
    ur: 'آپ کے مالیاتی اہداف',
    kn: 'ನಿಮ್ಮ ಆರ್ಥಿಕ ಗುರಿಗಳು',
    or: 'ଆପଣଙ୍କର ଆର୍ଥିକ ଲକ୍ଷ୍ୟ',
    ml: 'നിങ്ങളുടെ സാമ്പത്തിക ലക്ഷ്യങ്ങൾ',
    pa: 'ਤੁਹਾਡੇ ਵਿੱਤੀ ਟੀਚੇ',
    as: 'আপোনাৰ বিত্তীয় লক্ষ্যসমূহ',
    zh: '您的财富愿景画卷',
    es: 'Sus Manifestaciones Financieras',
    fr: 'Vos Manifestations Financières',
    ar: 'طموحاتك المالية المحققة',
    fa: 'اهداف مالی ثبت‌شده',
    de: 'Ihre finanziellen Manifestationen',
    ja: '保存した資産マイルストーン',
  },
  'vision.ideas_title': {
    en: 'Finance & Lifestyle Creation Ideas',
    hi: 'वित्त व जीवनशैली विचार',
    bn: 'আর্থিক ও জীবনযাত্রার ধারণাসমূহ',
    mr: 'वित्त आणि जीवनशैली कल्पना',
    te: 'ఆర్థిక & జీవనశైలి ఆలోచనలు',
    ta: 'நிதி & வாழ்க்கை முறை யோசனைகள்',
    gu: 'નાણાં અને જીવનશૈલીના વિચારો',
    ur: 'مالیات اور طرز زندگی کے آئیڈیاز',
    kn: 'ಹಣಕಾಸು ಮತ್ತು ಜೀವನಶೈಲಿ ಕಲ್ಪನೆಗಳು',
    or: 'ଅର୍ଥ ଓ ଜୀବନଶୈଳୀ ଧାରଣା',
    ml: 'ധനകാര്യവും ജീവിതശൈലിയും ആശയങ്ങൾ',
    pa: 'ਵਿੱਤ ਅਤੇ ਜੀਵਨ ਸ਼ੈਲੀ ਦੇ ਵਿਚਾਰ',
    as: 'বিত্ত আৰু জীৱনশৈলীৰ ধাৰণা',
    zh: '财务与生活灵感灵感库',
    es: 'Ideas de Finanzas y Estilo de Vida',
    fr: 'Idées Finances & Art de Vivre',
    ar: 'أفكار مالية ونمط حياة',
    fa: 'ایده‌های مالی و سبک زندگی',
    de: 'Finanz- & Lifestyle-Ideen',
    ja: 'ファイナンス＆ライフスタイルのアイデア',
  },
  'news.wire_dispatch_summary': {
    en: 'Wire Dispatch Summary',
    hi: 'वायर डिस्पैच सारांश',
    bn: 'ওয়্যার প্রেরণের সারাংশ',
    mr: 'वायर डिस्पॅच सारांश',
    te: 'వైర్ డిస్పాచ్ సారాంశం',
    ta: 'செய்தி சுருக்கம்',
    gu: 'વાયર ડિસ્પેચ સારાંશ',
    ur: 'وائر ترسیل کا خلاصہ',
    zh: '即时快讯摘要',
    es: 'Resumen del Despacho',
    fr: 'Résumé de la Dépêche',
    de: 'Meldungszusammenfassung',
  },
  'news.market_context': {
    en: 'Market Context & Institutional Impact',
    hi: 'बाजार संदर्भ और संस्थागत प्रभाव',
    bn: 'বাজারের প্রেক্ষাপট ও প্রাতিষ্ঠানিক প্রভাব',
    mr: 'बाजार संदर्भ आणि संस्थात्मक परिणाम',
    te: 'మార్కెట్ సందర్భం & సంస్థాగత ప్రభావం',
    ta: 'சந்தை சூழல் & தாக்கம்',
    gu: 'બજાર સંદર્ભ અને સંસ્થાકીય અસર',
    ur: 'مارکیٹ کا تناظر اور ادارہ جاتی اثر',
    zh: '市场背景与机构影响',
    es: 'Contexto de Mercado e Impacto',
    fr: 'Contexte de Marché et Impact',
    de: 'Marktkontext und Auswirkung',
  },
  'news.impact_rating': {
    en: 'Impact Rating',
    hi: 'प्रभाव रेटिंग',
    bn: 'প্রভাবের মাত্রা',
    mr: 'परिणाम रेटिंग',
    te: 'ప్రభావ రేటింగ్',
    ta: 'தாக்க மதிப்பீடு',
    gu: 'અસર રેટિંગ',
    zh: '影响评级',
    es: 'Nivel de Impacto',
    fr: "Niveau d'impact",
    de: 'Einflussbewertung',
  },
  'news.asset_implication': {
    en: 'Asset Allocation Implication',
    hi: 'संपत्ति आवंटन प्रभाव',
    bn: 'সম্পদ বণ্টনের প্রভাব',
    mr: 'मालमत्ता वाटप परिणाम',
    te: 'ఆస్తి కేటాయింపు ప్రభావం',
    ta: 'சொத்து ஒதுக்கீடு தாக்கம்',
    gu: 'સંપત્તિ ફાળવણી અસર',
    zh: '资产配置启示',
    es: 'Implicación de Activos',
    fr: 'Implication Patrimoniale',
    de: 'Auswirkung auf Vermögensallokation',
  },
  'news.source_filing': {
    en: 'Source Attribution & Regulatory Filings',
    hi: 'स्रोत सत्यापन और नियामक फाइलिंग',
    bn: 'উৎস নির্দেশ এবং নিয়ন্ত্রক নথিপত্র',
    mr: 'स्रोत सत्यापन आणि नियामक फाइलिंग्ज',
    te: 'మూల ధృవీకరణ & ఫైలింగ్‌లు',
    ta: 'மூல ஆவணங்கள் மற்றும் பதிவுகள்',
    zh: '信息来源与监管文件',
    es: 'Fuente y Registros Oficiales',
    fr: 'Attribution et Déclarations',
    de: 'Quellenangabe & Pflichtmitteilungen',
  },
  'news.read_full': {
    en: 'Read Full Article on Primary Source',
    hi: 'प्राथमिक स्रोत पर पूरा लेख पढ़ें',
    bn: 'মূল সূত্রে সম্পূর্ণ প্রতিবেদন পড়ুন',
    mr: 'मूळ स्रोतावर पूर्ण लेख वाचा',
    te: 'ప్రైమరీ సోర్స్‌లో పూర్తి వ్యాసం చదవండి',
    ta: 'முழு கட்டுரையை படிக்கவும்',
    zh: '阅读一手官方来源报道',
    es: 'Leer Artículo Completo en la Fuente',
    fr: "Lire l'Article Complet sur la Source",
    de: 'Vollständigen Artikel auf Primärquelle lesen',
  },
  'news.close': {
    en: 'Close Article',
    hi: 'लेख बंद करें',
    bn: 'নিবন্ধ বন্ধ করুন',
    mr: 'लेख बंद करा',
    te: 'వ్యాసం మూసివేయండి',
    ta: 'மூடு',
    zh: '关闭窗口',
    es: 'Cerrar Artículo',
    fr: "Fermer l'Article",
    de: 'Schließen',
  }
};

/**
 * Returns localized string for the specified key and language code.
 * Falls back to English if translation is missing.
 */
export const getTranslation = (key: string, langCode: string, defaultText?: string): string => {
  const entry = TRANSLATION_DICTIONARY[key];
  if (!entry) return defaultText || key;
  return entry[langCode] || entry['en'] || defaultText || key;
};

let translateScriptPromise: Promise<void> | null = null;

function ensureGoogleTranslateLoaded(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if ((window as any).google?.translate?.TranslateElement) return;
  if (translateScriptPromise) return;

  translateScriptPromise = new Promise<void>((resolve) => {
    const existing = document.getElementById('liddy-google-translate-script');
    if (existing) {
      resolve();
      return;
    }

    (window as any).googleTranslateElementInit = () => {
      try {
        if ((window as any).google?.translate?.TranslateElement) {
          new (window as any).google.translate.TranslateElement(
            {
              pageLanguage: 'en',
              includedLanguages:
                'en,hi,bn,mr,te,ta,gu,ur,kn,or,ml,pa,as,zh-CN,es,fr,ar,fa,de,ja,ru,it,pt',
              autoDisplay: false,
            },
            'google_translate_element'
          );
        }
      } catch {}
      resolve();
    };

    const script = document.createElement('script');
    script.id = 'liddy-google-translate-script';
    script.type = 'text/javascript';
    script.src = 'https://translate.google.com/translate_a/element.js?cb=googleTranslateElementInit';
    script.async = true;
    script.defer = true;
    script.onerror = () => {
      translateScriptPromise = null;
      resolve();
    };
    document.head.appendChild(script);
  });
}

/**
 * Triggers full-page translation for the whole app DOM in stealth mode
 * without any UI indicators or "Powered by" mentions.
 */
export const triggerGlobalTranslation = (langCode: string) => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const gLang = langCode === 'zh' ? 'zh-CN' : langCode;

  try {
    const hostname = window.location.hostname;
    if (langCode === 'en') {
      document.cookie = `googtrans=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/;`;
      document.cookie = `googtrans=; expires=Thu, 01 Jan 1970 00:00:00 UTC; domain=${hostname}; path=/;`;
      document.cookie = `googtrans=/en/en; path=/;`;
    } else {
      ensureGoogleTranslateLoaded();
      document.cookie = `googtrans=/en/${gLang}; path=/;`;
      document.cookie = `googtrans=/en/${gLang}; domain=${hostname}; path=/;`;
    }

    const selectCombo = document.querySelector('.goog-te-combo') as HTMLSelectElement | null;
    if (selectCombo) {
      if (selectCombo.value !== gLang) {
        selectCombo.value = gLang;
      }
      selectCombo.dispatchEvent(new Event('change', { bubbles: true }));
      selectCombo.dispatchEvent(new Event('input', { bubbles: true }));
    } else if (langCode !== 'en') {
      let attempts = 0;
      const interval = setInterval(() => {
        attempts++;
        const select = document.querySelector('.goog-te-combo') as HTMLSelectElement | null;
        if (select) {
          select.value = gLang;
          select.dispatchEvent(new Event('change', { bubbles: true }));
          select.dispatchEvent(new Event('input', { bubbles: true }));
          clearInterval(interval);
        } else if (attempts > 20) {
          clearInterval(interval);
        }
      }, 150);
    }
  } catch (err) {
    console.warn('Translation trigger note', err);
  }
};

/**
 * Custom hook to instantly synchronize translation whenever a dynamic
 * component (e.g. NewsDetailModal, CompanyDetailModal) mounts into the DOM.
 */
export const useTranslationSync = (langCode: string, isActive: boolean = true) => {
  useEffect(() => {
    if (!isActive || !langCode || langCode === 'en') return;

    // Immediate sync pulse
    triggerGlobalTranslation(langCode);

    // Staggered micro-pulses to translate newly created React Portal nodes
    const timer1 = setTimeout(() => triggerGlobalTranslation(langCode), 40);
    const timer2 = setTimeout(() => triggerGlobalTranslation(langCode), 140);
    const timer3 = setTimeout(() => triggerGlobalTranslation(langCode), 320);

    return () => {
      clearTimeout(timer1);
      clearTimeout(timer2);
      clearTimeout(timer3);
    };
  }, [langCode, isActive]);
};

