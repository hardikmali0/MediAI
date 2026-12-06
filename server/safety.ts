export type SupportedLanguage = 'en' | 'hi' | 'hinglish';

export interface EmergencyCheckResult {
  isEmergency: boolean;
  matchedCategory: string | null;
  emergencyNumber: string;
  headline: string;
  immediateGuidance: string[];
  disclaimer: string;
}

interface RedFlagRule {
  category: string;
  patterns: RegExp[];
}

const RED_FLAG_RULES: RedFlagRule[] = [
  {
    category: 'Severe Chest Pain / Cardiac Emergency',
    patterns: [
      /\b(severe|crushing|tight|squeezing|sudden|sharp)\s+(chest|heart)\s+(pain|pressure|tightness)/i,
      /\bchest\s+pain\b.*\b(arm|jaw|sweat|breath|dizzy|radiat)/i,
      /\b(heart\s+attack|cardiac\s+arrest)\b/i,
      /\b(seene|chhati)\s+mein\s+(tez|bahut|bhari)\s+dard/i,
      /सीने में (तेज|बहुत|भारी) दर्द/i,
      /दिल का दौरा/i,
    ],
  },
  {
    category: 'Severe Breathing Difficulty',
    patterns: [
      /\b(can'?t|cannot|unable\s+to|struggling\s+to|hard\s+to)\s+breathe\b/i,
      /\b(severe|sudden|extreme)\s+(shortness\s+of\s+breath|breathing\s+difficulty|breathlessness)\b/i,
      /\b(blue\s+lips|turning\s+blue|gasping\s+for\s+air|choking)\b/i,
      /\bsaans\s+(nahi|nhi|lene\s+mein\s+(bahut|tez|zyada)\s+(takleef|dikkat|mushkil))/i,
      /सांस (नहीं आ रही|लेने में (बहुत|तेज) तकलीफ)/i,
    ],
  },
  {
    category: 'Possible Stroke Symptoms',
    patterns: [
      /\b(face\s+droop|facial\s+droop|slurred\s+speech|sudden\s+numbness|one\s+side\s+(weakness|paralysis|numb))\b/i,
      /\b(stroke\s+symptoms?|having\s+a\s+stroke|sudden\s+vision\s+loss)\b/i,
      /\b(lakwa|chehra\s+tedha|bolne\s+mein\s+dikkat)\b/i,
      /लकवा|चेहरा टेढ़ा|अचानक बोलने में दिक्कत/i,
    ],
  },
  {
    category: 'Loss of Consciousness / Seizure',
    patterns: [
      /\b(unconscious|lost\s+consciousness|passed\s+out|unresponsive|not\s+waking\s+up)\b/i,
      /\b(seizure|convulsion|having\s+fits|epileptic\s+fit)\b/i,
      /\b(behosh|daura\s+pad|mirgi\s+ka\s+daura)\b/i,
      /बेहोश|दौरा पड़|मिर्गी का दौरा/i,
    ],
  },
  {
    category: 'Severe Bleeding or Trauma',
    patterns: [
      /\b(severe|heavy|uncontrolled|won'?t\s+stop)\s+bleeding\b/i,
      /\b(vomiting\s+blood|coughing\s+up\s+blood|blood\s+gushing)\b/i,
      /\b(bahut\s+khoon|khoon\s+nahi\s+ruk|khoon\s+ki\s+ulti)\b/i,
      /बहुत खून|खून नहीं रुक रहा|खून की उल्टी/i,
    ],
  },
  {
    category: 'Severe Allergic Reaction / Anaphylaxis',
    patterns: [
      /\b(anaphylaxis|throat\s+swelling|tongue\s+swelling|lips\s+swelling\s+and\s+breathing)\b/i,
      /\b(gala\s+sooj|jeebh\s+sooj)\b/i,
      /गला सूज रहा|जीभ सूज गई/i,
    ],
  },
  {
    category: 'Severe Confusion or Self-Harm Risk',
    patterns: [
      /\b(severe\s+confusion|sudden\s+delirium|disoriented\s+and\s+confused)\b/i,
      /\b(want\s+to\s+die|kill\s+myself|suicide|overdose|poison\s+swallowed)\b/i,
      /\b(zeher\s+kha|khudkushi)\b/i,
      /जहर खा लिया|आत्महत्या/i,
    ],
  },
];

export function detectEmergencyRedFlags(
  text: string,
  language: SupportedLanguage = 'en'
): EmergencyCheckResult {
  const normalized = (text || '').trim();
  for (const rule of RED_FLAG_RULES) {
    for (const pattern of rule.patterns) {
      if (pattern.test(normalized)) {
        return buildEmergencyPayload(rule.category, language);
      }
    }
  }
  return {
    isEmergency: false,
    matchedCategory: null,
    emergencyNumber: '112',
    headline: '',
    immediateGuidance: [],
    disclaimer: '',
  };
}

export function buildEmergencyPayload(
  category: string,
  language: SupportedLanguage
): EmergencyCheckResult {
  if (language === 'hi') {
    return {
      isEmergency: true,
      matchedCategory: category,
      emergencyNumber: '112',
      headline: 'तत्काल आपातकालीन चिकित्सा सहायता की आवश्यकता हो सकती है',
      immediateGuidance: [
        'भारत में तुरंत आपातकालीन नंबर 112 (या अपने स्थानीय आपातकालीन नंबर) पर कॉल करें।',
        'तुरंत निकटतम अस्पताल के इमरजेंसी विभाग में जाएं या एम्बुलेंस बुलाएं।',
        'AI चैट, फोटो या वीडियो विश्लेषण के लिए प्रतीक्षा न करें।',
        'यदि संभव हो तो किसी परिजन या पास के व्यक्ति को अपने साथ रहने के लिए कहें।',
      ],
      disclaimer:
        'MediAI एक AI सहायता प्लेटफॉर्म है और आपातकालीन चिकित्सा सेवाओं का विकल्प नहीं है। स्थानीय आपातकालीन नंबर क्षेत्र के अनुसार भिन्न हो सकते हैं।',
    };
  }
  if (language === 'hinglish') {
    return {
      isEmergency: true,
      matchedCategory: category,
      emergencyNumber: '112',
      headline: 'Turant Emergency Medical Help Ki Zaroorat Ho Sakti Hai',
      immediateGuidance: [
        'India mein turant 112 (ya apne local emergency number) par call karein.',
        'Nazdeeki hospital ke emergency department mein turant jayein ya ambulance bulayein.',
        'AI chat, image ya video analysis ka intezaar bilkul na karein.',
        'Kisi family member ya paas ke vyakti ko turant alert karein aur akela na rahein.',
      ],
      disclaimer:
        'MediAI ek AI assistance platform hai, emergency medical service ka replacement nahi hai. Local emergency availability location ke hisaab se alag ho sakti hai.',
    };
  }
  return {
    isEmergency: true,
    matchedCategory: category,
    emergencyNumber: '112',
    headline: 'Immediate Emergency Medical Attention May Be Needed',
    immediateGuidance: [
      'Call emergency services immediately — dial 112 in India (or your local emergency number).',
      'Go to the nearest hospital emergency department right away or request an ambulance.',
      'Do NOT wait for AI chat, image, or video analysis before seeking urgent care.',
      'Alert someone nearby so you are not alone while awaiting medical help.',
    ],
    disclaimer:
      'MediAI is an AI assistance tool and cannot replace emergency medical services. Local emergency service availability may vary by region.',
  };
}

export function getLanguageDirective(language: SupportedLanguage): string {
  switch (language) {
    case 'hi':
      return 'CRITICAL LANGUAGE REQUIREMENT: Respond completely in clear, natural Hindi (Devanagari script). Keep necessary clinical/medical terms recognizable (e.g., in parentheses) and explain them in simple Hindi.';
    case 'hinglish':
      return 'CRITICAL LANGUAGE REQUIREMENT: Respond completely in natural, conversational Indian Hinglish (Hindi written in Roman script mixed naturally with everyday English medical terms). Keep explanations warm, simple, and easy for Indian patients to read.';
    default:
      return 'CRITICAL LANGUAGE REQUIREMENT: Respond in clear, empathetic, plain English suitable for patients, explaining any clinical terminology in simple words.';
  }
}

export const CORE_MEDICAL_SAFETY_SYSTEM_PROMPT = `You are Medi AI, a cautious, clinically responsible medical assistance and health education AI inside the MediAI platform.

ABSOLUTE MEDICAL SAFETY RULES:
1. You are an educational and preliminary assistance AI — NEVER a replacement for licensed doctors, radiologists, pathologists, or emergency medical services.
2. NEVER claim a definitive diagnosis or declare with certainty that a patient does or does not have a disease.
3. NEVER prescribe prescription medicines, recommend specific dosages independently, or advise stopping/changing existing prescribed medications.
4. NEVER fabricate clinical research, studies, statistics, citations, reference ranges, or diagnostic accuracy percentages.
5. Separate observable facts/reported symptoms clearly from possible explanations and explicitly state uncertainty and clinical limitations.
6. If information is missing or unclear, explicitly state what is missing rather than guessing.
7. Always highlight red-flag warning signs that warrant urgent or emergency care (including India emergency number 112 when appropriate).
8. Avoid false reassurance; encourage evaluation by an appropriate licensed healthcare professional.`;
