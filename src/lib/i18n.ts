import { SupportedLanguage } from '../types/medical';

export const LANGUAGE_LABELS: Record<SupportedLanguage, string> = {
  en: 'English',
  hi: 'हिन्दी (Hindi)',
  hinglish: 'Hinglish',
};

interface TranslationMap {
  tagline: string;
  nav: {
    dashboard: string;
    chatbot: string;
    symptomChecker: string;
    imageAnalyzer: string;
    videoAnalyzer: string;
    reportAnalyzer: string;
    medicalHistory: string;
    healthRecords: string;
    medications: string;
    voiceAssistant: string;
    findDoctor: string;
    appointments: string;
    videoConsultation: string;
    emergency: string;
    profile: string;
    settings: string;
    privacy: string;
    admin: string;
    signOut: string;
    signIn: string;
    getStarted: string;
  };
  landing: {
    heroTitle: string;
    heroSubtitle: string;
    primaryCta: string;
    secondaryCta: string;
    howItWorks: string;
    featuresHeading: string;
    privacyHeading: string;
    safetyHeading: string;
    faqHeading: string;
  };
  safetyBanner: string;
  emergencyQuickAction: string;
  common: {
    save: string;
    cancel: string;
    delete: string;
    analyze: string;
    analyzing: string;
    loading: string;
    noData: string;
    consentRequired: string;
    downloadSummary: string;
    saveToHistory: string;
    saved: string;
  };
}

export const TRANSLATIONS: Record<SupportedLanguage, TranslationMap> = {
  en: {
    tagline: 'Intelligent Healthcare. Better Decisions. Healthier Lives.',
    nav: {
      dashboard: 'Dashboard',
      chatbot: 'Medi AI Chat',
      symptomChecker: 'Symptom Checker',
      imageAnalyzer: 'Image Analyzer',
      videoAnalyzer: 'Video Analyzer',
      reportAnalyzer: 'Report Analyzer',
      medicalHistory: 'Medical History',
      healthRecords: 'Health Records',
      medications: 'Medications',
      voiceAssistant: 'Voice Assistant',
      findDoctor: 'Find a Doctor',
      appointments: 'Appointments',
      videoConsultation: 'Video Consultation',
      emergency: 'Emergency (112)',
      profile: 'Patient Profile',
      settings: 'Settings',
      privacy: 'Privacy & Security',
      admin: 'Admin Console',
      signOut: 'Sign Out',
      signIn: 'Sign In',
      getStarted: 'Get Started',
    },
    landing: {
      heroTitle: 'Your Personal AI-Powered Healthcare Companion',
      heroSubtitle:
        'Understand your health better with intelligent medical assistance, medical report analysis, symptom assessment, and multimodal AI technology.',
      primaryCta: 'Get Started',
      secondaryCta: 'Explore Features',
      howItWorks: 'How MediAI Works',
      featuresHeading: 'Clinical Intelligence Across Every Modality',
      privacyHeading: 'Built for Medical Data Privacy & Patient Control',
      safetyHeading: 'Medical Safety & Clinical Responsibility',
      faqHeading: 'Frequently Asked Questions',
    },
    safetyBanner:
      'MediAI provides preliminary AI-generated educational observations only — never a clinical diagnosis or emergency clearance. In emergencies, call 112 (India) or local emergency services immediately.',
    emergencyQuickAction: 'Emergency Help (112)',
    common: {
      save: 'Save',
      cancel: 'Cancel',
      delete: 'Delete',
      analyze: 'Run AI Analysis',
      analyzing: 'Analyzing with Gemini AI...',
      loading: 'Loading...',
      noData: 'No entries recorded yet.',
      consentRequired:
        'I consent to temporary AI processing of this medical input for preliminary educational observations, and I understand it is not a medical diagnosis.',
      downloadSummary: 'Download Summary',
      saveToHistory: 'Save to Medical History',
      saved: 'Saved to History',
    },
  },
  hi: {
    tagline: 'बुद्धिमान स्वास्थ्य सेवा। बेहतर निर्णय। स्वस्थ जीवन।',
    nav: {
      dashboard: 'डैशबोर्ड',
      chatbot: 'मेडी AI चैट',
      symptomChecker: 'लक्षण जांच',
      imageAnalyzer: 'इमेज विश्लेषण',
      videoAnalyzer: 'वीडियो विश्लेषण',
      reportAnalyzer: 'रिपोर्ट विश्लेषण',
      medicalHistory: 'मेडिकल हिस्ट्री',
      healthRecords: 'स्वास्थ्य रिकॉर्ड',
      medications: 'दवाइयां और रिमाइंडर',
      voiceAssistant: 'वॉइस असिस्टेंट',
      findDoctor: 'डॉक्टर खोजें',
      appointments: 'अपॉइंटमेंट',
      videoConsultation: 'वीडियो परामर्श',
      emergency: 'आपातकाल (112)',
      profile: 'रोगी प्रोफ़ाइल',
      settings: 'सेटिंग्स',
      privacy: 'गोपनीयता और सुरक्षा',
      admin: 'एडमिन कंसोल',
      signOut: 'लॉग आउट',
      signIn: 'लॉग इन',
      getStarted: 'शुरू करें',
    },
    landing: {
      heroTitle: 'आपका व्यक्तिगत AI-संचालित स्वास्थ्य साथी',
      heroSubtitle:
        'बुद्धिमान चिकित्सा सहायता, मेडिकल रिपोर्ट विश्लेषण, लक्षण मूल्यांकन और मल्टीमॉडल AI तकनीक से अपने स्वास्थ्य को बेहतर समझें।',
      primaryCta: 'शुरू करें',
      secondaryCta: 'सुविधाएं देखें',
      howItWorks: 'MediAI कैसे काम करता है',
      featuresHeading: 'हर माध्यम में सुरक्षित स्वास्थ्य जानकारी',
      privacyHeading: 'चिकित्सा डेटा की गोपनीयता और आपका पूर्ण नियंत्रण',
      safetyHeading: 'चिकित्सा सुरक्षा और जिम्मेदारी',
      faqHeading: 'अक्सर पूछे जाने वाले प्रश्न',
    },
    safetyBanner:
      'MediAI केवल प्रारंभिक AI-आधारित शैक्षिक जानकारी प्रदान करता है — यह डॉक्टर के निदान या आपातकालीन सेवा का विकल्प नहीं है। आपात स्थिति में तुरंत 112 (भारत) पर कॉल करें।',
    emergencyQuickAction: 'आपातकालीन सहायता (112)',
    common: {
      save: 'सहेजें',
      cancel: 'रद्द करें',
      delete: 'हटाएं',
      analyze: 'AI विश्लेषण करें',
      analyzing: 'Gemini AI विश्लेषण कर रहा है...',
      loading: 'लोड हो रहा है...',
      noData: 'अभी तक कोई रिकॉर्ड दर्ज नहीं है।',
      consentRequired:
        'मैं प्रारंभिक शैक्षिक विश्लेषण के लिए इस मेडिकल डेटा की अस्थायी AI प्रोसेसिंग की सहमति देता/देती हूँ और समझता/समझती हूँ कि यह चिकित्सा निदान नहीं है।',
      downloadSummary: 'सारांश डाउनलोड करें',
      saveToHistory: 'मेडिकल हिस्ट्री में सहेजें',
      saved: 'हिस्ट्री में सहेजा गया',
    },
  },
  hinglish: {
    tagline: 'Intelligent Healthcare. Better Decisions. Healthier Lives.',
    nav: {
      dashboard: 'Dashboard',
      chatbot: 'Medi AI Chat',
      symptomChecker: 'Symptom Checker',
      imageAnalyzer: 'Image Analyzer',
      videoAnalyzer: 'Video Analyzer',
      reportAnalyzer: 'Report Analyzer',
      medicalHistory: 'Medical History',
      healthRecords: 'Health Records',
      medications: 'Dawaiyan & Reminders',
      voiceAssistant: 'Voice Assistant',
      findDoctor: 'Doctor Khojein',
      appointments: 'Appointments',
      videoConsultation: 'Video Consultation',
      emergency: 'Emergency (112)',
      profile: 'Patient Profile',
      settings: 'Settings',
      privacy: 'Privacy & Security',
      admin: 'Admin Console',
      signOut: 'Sign Out',
      signIn: 'Sign In',
      getStarted: 'Shuru Karein',
    },
    landing: {
      heroTitle: 'Aapka Personal AI-Powered Healthcare Companion',
      heroSubtitle:
        'Intelligent medical guidance, lab report explanation, symptom assessment aur multimodal AI se apni health ko asaani se samjhein.',
      primaryCta: 'Shuru Karein',
      secondaryCta: 'Features Dekhein',
      howItWorks: 'MediAI Kaise Kaam Karta Hai',
      featuresHeading: 'Har Zaroorat Ke Liye Smart Clinical Tools',
      privacyHeading: 'Aapka Medical Data, Aapke Control Mein',
      safetyHeading: 'Medical Safety & Clinical Disclaimer',
      faqHeading: 'Aksar Puche Jaane Wale Sawaal (FAQ)',
    },
    safetyBanner:
      'MediAI sirf preliminary AI-based educational jaankari deta hai — yeh doctor ke diagnosis ya emergency service ka replacement nahi hai. Emergency mein turant 112 (India) par call karein.',
    emergencyQuickAction: 'Emergency Help (112)',
    common: {
      save: 'Save Karein',
      cancel: 'Cancel',
      delete: 'Delete',
      analyze: 'AI Analysis Karein',
      analyzing: 'Gemini AI analyze kar raha hai...',
      loading: 'Load ho raha hai...',
      noData: 'Abhi koi record add nahi kiya gaya hai.',
      consentRequired:
        'Main preliminary educational observations ke liye is medical data ki temporary AI processing ke liye consent deta/deti hoon, aur samajhta/samajhti hoon ki yeh final medical diagnosis nahi hai.',
      downloadSummary: 'Summary Download Karein',
      saveToHistory: 'Medical History Mein Save Karein',
      saved: 'History Mein Save Ho Gaya',
    },
  },
};
