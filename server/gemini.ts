import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  CORE_MEDICAL_SAFETY_SYSTEM_PROMPT,
  getLanguageDirective,
  type SupportedLanguage,
} from './safety.ts';
import {
  generateAnthropicJsonText,
  getPrimaryClaudeModel,
  isAnthropicConfigured,
  normalizeImageMimeType,
  type AnthropicContentBlock,
} from './anthropic.ts';

const GEMINI_MODEL = process.env.GEMINI_MODEL?.trim() || 'gemini-4-hydrogen';
const FALLBACK_GEMINI_MODEL = 'gemini-3.1-flash-lite';
const TRANSCRIBE_MODEL = 'gemini-3.5-transcribe';
const TTS_MODEL = 'gemini-3.8-flash-lite-tts';

const GEMINI_KEY_ENV_ALIASES = [
  'GEMINI_API_KEY',
  'GOOGLE_GEMINI_API_KEY',
  'GOOGLE_GENERATIVE_AI_API_KEY',
  'GEMINI_KEY',
  'GENAI_API_KEY',
  'GOOGLE_API_KEY',
  'VITE_GEMINI_API_KEY',
  'NEXT_PUBLIC_GEMINI_API_KEY',
  'REACT_APP_GEMINI_API_KEY',
  'API_KEY',
] as const;

function lookupGeminiApiKey(): { key: string | null; isPlaceholder: boolean } {
  const normalizedEnv = new Map<string, string>();
  for (const [k, v] of Object.entries(process.env)) {
    if (typeof v === 'string') {
      normalizedEnv.set(k.trim().toUpperCase(), v);
    }
  }

  let sawPlaceholder = false;
  for (const alias of GEMINI_KEY_ENV_ALIASES) {
    const raw = normalizedEnv.get(alias);
    if (!raw) continue;
    const cleaned = raw.trim().replace(/^["']|["']$/g, '').trim();
    if (!cleaned) continue;
    if (cleaned === 'MY_GEMINI_API_KEY' || cleaned.toLowerCase().includes('your_gemini')) {
      sawPlaceholder = true;
      continue;
    }
    // Keys starting with sk- belong to Anthropic/BluesMinds/OpenAI gateways, not Gemini (AIza...)
    if (cleaned.startsWith('sk-')) {
      continue;
    }
    return { key: cleaned, isPlaceholder: false };
  }
  return { key: null, isPlaceholder: sawPlaceholder };
}

export function resolveGeminiApiKey(): string {
  const { key, isPlaceholder } = lookupGeminiApiKey();
  if (!key) {
    if (isPlaceholder) {
      throw new Error(
        'GEMINI_API_KEY is still set to the placeholder "MY_GEMINI_API_KEY". Add ANTHROPIC_API_KEY (Claude) or a real GEMINI_API_KEY in Vercel → Settings → Environment Variables, then Redeploy.'
      );
    }
    throw new Error(
      'No AI API key is configured on this server. Add ANTHROPIC_API_KEY (for Claude Opus 5.5) or GEMINI_API_KEY in Vercel → Project Settings → Environment Variables, select Production & Preview, Save, and then click Redeploy.'
    );
  }
  return key;
}

export function getActiveAiProvider(): 'anthropic' | 'gemini' | 'none' {
  const forced = process.env.AI_PROVIDER?.trim().toLowerCase();
  const hasAnthropic = isAnthropicConfigured();
  const hasGemini = isGeminiConfigured();

  if (forced === 'anthropic' && hasAnthropic) return 'anthropic';
  if (forced === 'gemini' && hasGemini) return 'gemini';
  if (hasAnthropic && !hasGemini) return 'anthropic';
  if (hasGemini) return 'gemini';
  return 'none';
}

export function getActivePrimaryModel(): string {
  const provider = getActiveAiProvider();
  if (provider === 'anthropic') return getPrimaryClaudeModel();
  return GEMINI_MODEL;
}

export function isAnyAiConfigured(): boolean {
  return isGeminiConfigured() || isAnthropicConfigured();
}

let cachedAi: GoogleGenAI | null = null;
let cachedAiKey: string | null = null;
let cachedTtsAi: GoogleGenAI | null = null;
let cachedTtsAiKey: string | null = null;

export function getAiClient(): GoogleGenAI {
  const apiKey = resolveGeminiApiKey();
  if (!cachedAi || cachedAiKey !== apiKey) {
    cachedAi = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    cachedAiKey = apiKey;
  }
  return cachedAi;
}

export function getTtsClient(): GoogleGenAI {
  const apiKey = resolveGeminiApiKey();
  if (!cachedTtsAi || cachedTtsAiKey !== apiKey) {
    cachedTtsAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    cachedTtsAiKey = apiKey;
  }
  return cachedTtsAi;
}

export function isGeminiConfigured(): boolean {
  const { key } = lookupGeminiApiKey();
  return Boolean(key && key.length > 10);
}

function shouldTryFallbackModel(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes('503') ||
    msg.includes('unavailable') ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('404') ||
    msg.includes('not_found') ||
    msg.includes('not found') ||
    msg.includes('429') ||
    msg.includes('resource_exhausted')
  );
}

async function withRetry<T>(fn: () => Promise<T>, retries = 1): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (
        msg.includes('API_KEY_INVALID') ||
        msg.includes('PERMISSION_DENIED') ||
        msg.includes('400') ||
        msg.includes('403') ||
        msg.includes('404') ||
        msg.includes('NOT_FOUND')
      ) {
        throw err;
      }
      if (attempt < retries) {
        await new Promise((resolve) => setTimeout(resolve, 450 * (attempt + 1)));
      }
    }
  }
  throw lastError;
}

type GenerateContentParams = Parameters<GoogleGenAI['models']['generateContent']>[0];
type GenerateContentResult = Awaited<ReturnType<GoogleGenAI['models']['generateContent']>>;

async function generateWithModelFallback(
  ai: GoogleGenAI,
  params: Omit<GenerateContentParams, 'model'>,
  primaryModel = GEMINI_MODEL
): Promise<GenerateContentResult> {
  try {
    return await withRetry(
      () =>
        ai.models.generateContent({
          ...params,
          model: primaryModel,
        }),
      1
    );
  } catch (err) {
    if (primaryModel === FALLBACK_GEMINI_MODEL || !shouldTryFallbackModel(err)) {
      throw err;
    }

    const fallbackConfig = params.config ? { ...params.config } : undefined;
    if (fallbackConfig && 'thinkingConfig' in fallbackConfig) {
      delete fallbackConfig.thinkingConfig;
    }

    return await withRetry(
      () =>
        ai.models.generateContent({
          ...params,
          model: FALLBACK_GEMINI_MODEL,
          ...(fallbackConfig ? { config: fallbackConfig } : {}),
        }),
      1
    );
  }
}

function safeJsonParse<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1)) as T;
      } catch {
        return fallback;
      }
    }
    return fallback;
  }
}

export interface ChatTurnInput {
  role: 'user' | 'assistant';
  content: string;
}

export interface ChatAnalysisOutput {
  medicalAssessment: string;
  symptomsIdentified: string[];
  possibleCauses: string[];
  riskAssessment: string;
  riskLevel: 'low' | 'moderate' | 'urgent' | 'emergency';
  recommendedNextSteps: string[];
  medicalSpecialist: string;
  importantWarning: string;
  followUpQuestions: string[];
  disclaimer: string;
}

export async function runMedicalChat(params: {
  message: string;
  history: ChatTurnInput[];
  language: SupportedLanguage;
  patientContext?: string;
}): Promise<ChatAnalysisOutput> {
  const historyText = params.history
    .slice(-8)
    .map((h) => `${h.role === 'user' ? 'Patient' : 'Medi AI'}: ${h.content}`)
    .join('\n');

  const prompt = [
    params.patientContext ? `Patient background (shared with user consent): ${params.patientContext}` : '',
    historyText ? `Recent conversation:\n${historyText}` : '',
    `Current patient question/message:\n${params.message}`,
    'Respond strictly using the JSON schema provided. Ask 2-3 helpful clarifying follow-up questions.',
  ]
    .filter(Boolean)
    .join('\n\n');

  const systemInstruction = `${CORE_MEDICAL_SAFETY_SYSTEM_PROMPT}\n\n${getLanguageDirective(params.language)}`;
  let rawText: string | undefined;

  if (getActiveAiProvider() === 'anthropic') {
    rawText = await generateAnthropicJsonText({
      systemInstruction,
      userContent: prompt,
      jsonShapeHint: `{
  "medicalAssessment": "string",
  "symptomsIdentified": ["string"],
  "possibleCauses": ["string"],
  "riskAssessment": "string",
  "riskLevel": "low | moderate | urgent | emergency",
  "recommendedNextSteps": ["string"],
  "medicalSpecialist": "string",
  "importantWarning": "string",
  "followUpQuestions": ["string"],
  "disclaimer": "string"
}`,
    });
  } else {
    const ai = getAiClient();
    const response = await generateWithModelFallback(ai, {
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            medicalAssessment: {
              type: Type.STRING,
              description: 'Preliminary educational explanation based on the patient message.',
            },
            symptomsIdentified: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'List of symptoms mentioned by the patient (or empty array if general question).',
            },
            possibleCauses: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Possible explanations without claiming a definitive diagnosis.',
            },
            riskAssessment: {
              type: Type.STRING,
              description: 'Explanation of concern level (low, moderate, urgent) and clinical uncertainty.',
            },
            riskLevel: {
              type: Type.STRING,
              description: 'One of: low, moderate, urgent, emergency.',
            },
            recommendedNextSteps: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Safe, evidence-based general next steps.',
            },
            medicalSpecialist: {
              type: Type.STRING,
              description: 'Appropriate medical specialty to consult when relevant.',
            },
            importantWarning: {
              type: Type.STRING,
              description: 'Red-flag symptoms that require urgent/emergency medical attention (mentioning 112 for India).',
            },
            followUpQuestions: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: '2-3 relevant follow-up questions to better understand context.',
            },
            disclaimer: {
              type: Type.STRING,
              description: 'Clear non-diagnostic medical disclaimer in the chosen language.',
            },
          },
          required: [
            'medicalAssessment',
            'symptomsIdentified',
            'possibleCauses',
            'riskAssessment',
            'riskLevel',
            'recommendedNextSteps',
            'medicalSpecialist',
            'importantWarning',
            'followUpQuestions',
            'disclaimer',
          ],
        },
      },
    });
    rawText = response.text;
  }

  const parsed = safeJsonParse<ChatAnalysisOutput>(rawText, {
    medicalAssessment: rawText || 'Unable to generate a structured response.',
    symptomsIdentified: [],
    possibleCauses: [],
    riskAssessment: 'Unable to determine concern level automatically; consult a doctor.',
    riskLevel: 'moderate',
    recommendedNextSteps: ['Consult a licensed healthcare professional for clinical evaluation.'],
    medicalSpecialist: 'General Physician',
    importantWarning: 'If symptoms worsen rapidly or feel severe, seek emergency care (112 in India).',
    followUpQuestions: [],
    disclaimer: 'MediAI provides preliminary health education only and does not replace a licensed doctor.',
  });

  if (!['low', 'moderate', 'urgent', 'emergency'].includes(parsed.riskLevel)) {
    parsed.riskLevel = 'moderate';
  }
  return parsed;
}

export interface SymptomAssessmentOutput {
  summary: string;
  symptomsReported: string[];
  possibleExplanations: string[];
  riskIndicators: string[];
  riskLevel: 'low' | 'moderate' | 'urgent' | 'emergency';
  attentionLevel: string;
  recommendedSpecialist: string;
  doctorQuestions: string[];
  nextSteps: string[];
  warningSigns: string;
  limitations: string;
  disclaimer: string;
}

export async function runSymptomAssessment(params: {
  symptoms: string[];
  freeText: string;
  onset: string;
  severity: string;
  progression: string;
  frequency: string;
  associatedSymptoms: string;
  medicalHistory: string;
  language: SupportedLanguage;
}): Promise<SymptomAssessmentOutput> {
  const prompt = `Patient Symptom Intake:
- Selected symptoms: ${params.symptoms.join(', ') || 'None selected'}
- Additional description: ${params.freeText || 'None provided'}
- Onset / duration: ${params.onset || 'Not specified'}
- Severity: ${params.severity || 'Not specified'}
- Progression (getting worse/better/stable): ${params.progression || 'Not specified'}
- Pattern (continuous/occasional): ${params.frequency || 'Not specified'}
- Associated symptoms: ${params.associatedSymptoms || 'None reported'}
- Relevant medical history: ${params.medicalHistory || 'None provided'}

Provide a conservative preliminary symptom assessment following strict clinical safety principles.`;

  const systemInstruction = `${CORE_MEDICAL_SAFETY_SYSTEM_PROMPT}\n\nUse conservative triage guidance. Never claim certainty or rule out serious conditions.\n\n${getLanguageDirective(params.language)}`;
  let rawText: string | undefined;

  if (getActiveAiProvider() === 'anthropic') {
    rawText = await generateAnthropicJsonText({
      systemInstruction,
      userContent: prompt,
      jsonShapeHint: `{
  "summary": "string",
  "symptomsReported": ["string"],
  "possibleExplanations": ["string"],
  "riskIndicators": ["string"],
  "riskLevel": "low | moderate | urgent | emergency",
  "attentionLevel": "string",
  "recommendedSpecialist": "string",
  "doctorQuestions": ["string"],
  "nextSteps": ["string"],
  "warningSigns": "string",
  "limitations": "string",
  "disclaimer": "string"
}`,
    });
  } else {
    const ai = getAiClient();
    const response = await generateWithModelFallback(ai, {
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: { type: Type.STRING },
            symptomsReported: { type: Type.ARRAY, items: { type: Type.STRING } },
            possibleExplanations: { type: Type.ARRAY, items: { type: Type.STRING } },
            riskIndicators: { type: Type.ARRAY, items: { type: Type.STRING } },
            riskLevel: { type: Type.STRING },
            attentionLevel: { type: Type.STRING },
            recommendedSpecialist: { type: Type.STRING },
            doctorQuestions: { type: Type.ARRAY, items: { type: Type.STRING } },
            nextSteps: { type: Type.ARRAY, items: { type: Type.STRING } },
            warningSigns: { type: Type.STRING },
            limitations: { type: Type.STRING },
            disclaimer: { type: Type.STRING },
          },
          required: [
            'summary',
            'symptomsReported',
            'possibleExplanations',
            'riskIndicators',
            'riskLevel',
            'attentionLevel',
            'recommendedSpecialist',
            'doctorQuestions',
            'nextSteps',
            'warningSigns',
            'limitations',
            'disclaimer',
          ],
        },
      },
    });
    rawText = response.text;
  }

  const parsed = safeJsonParse<SymptomAssessmentOutput>(rawText, {
    summary: rawText || 'Assessment generated.',
    symptomsReported: params.symptoms,
    possibleExplanations: [],
    riskIndicators: [],
    riskLevel: 'moderate',
    attentionLevel: 'Consult a healthcare professional for evaluation.',
    recommendedSpecialist: 'General Physician',
    doctorQuestions: [],
    nextSteps: [],
    warningSigns: 'Seek immediate emergency care (112 in India) if severe symptoms occur.',
    limitations: 'Preliminary AI intake cannot perform physical exams or diagnostic tests.',
    disclaimer: 'Not a medical diagnosis.',
  });

  if (!['low', 'moderate', 'urgent', 'emergency'].includes(parsed.riskLevel)) {
    parsed.riskLevel = 'moderate';
  }
  return parsed;
}

export interface MultimodalAnalysisOutput {
  summary: string;
  observations: string;
  possibleExplanations: string;
  limitations: string;
  warningSigns: string;
  nextSteps: string;
  specialist: string;
  riskLevel: 'low' | 'moderate' | 'urgent' | 'emergency';
  disclaimer: string;
}

export async function runMedicalImageAnalysis(params: {
  base64Data: string;
  mimeType: string;
  category: string;
  symptoms: string;
  history: string;
  language: SupportedLanguage;
}): Promise<MultimodalAnalysisOutput> {
  const categoryInstructions: Record<string, string> = {
    skin: 'Category: Skin photograph. Describe visible surface features (redness, swelling, rash pattern, discoloration, acne, visible irritation, wound/lesion traits). NEVER diagnose skin cancer or dermatologic disease conclusively. Recommend dermatological evaluation when appropriate.',
    xray: 'Category: X-ray image (chest, bone, or joint). Describe visible anatomical structures and areas that may warrant professional radiological review. NEVER declare an X-ray clinically normal or definitively abnormal.',
    mri: 'Category: MRI scan image. Provide preliminary visual description of visible anatomical planes/structures where recognizable, and strongly warn that MRI interpretation requires a qualified radiologist reviewing the full multi-slice series and clinical history.',
    ct: 'Category: CT scan image. Describe visible anatomical structures and any notable visual asymmetries requiring formal radiology review. Never provide clinical clearance.',
    eye: 'Category: External eye photograph. Describe visible external features such as conjunctival redness, swelling, discharge, or lid irritation. NEVER claim to diagnose retinal or internal ocular disease from an ordinary photograph.',
    wound: 'Category: Wound photograph. Describe visible wound edges, surrounding redness, swelling, exudate/discharge, or discoloration. Clearly highlight infection warning signs (spreading redness, warmth, pus, fever, worsening pain) and recommend timely medical evaluation.',
  };

  const prompt = `${categoryInstructions[params.category] || 'Category: Medical image.'}
Patient-reported symptoms: ${params.symptoms || 'None provided'}
Relevant medical history: ${params.history || 'None provided'}

CRITICAL CONSTRAINTS:
- NEVER output invented diagnostic accuracy percentages or numeric confidence scores.
- Separate neutral visual observations from possible interpretations.
- Explicitly note image-quality, lighting, angle, single-frame, and missing-clinical-exam limitations.
- If the uploaded image does not appear to be a clear medical/clinical image for this category, state that transparently in observations and limitations.`;

  const systemInstruction = `${CORE_MEDICAL_SAFETY_SYSTEM_PROMPT}\n\n${getLanguageDirective(params.language)}`;
  let rawText: string | undefined;

  if (getActiveAiProvider() === 'anthropic') {
    rawText = await generateAnthropicJsonText({
      systemInstruction,
      userContent: [
        {
          type: 'image',
          source: {
            type: 'base64',
            media_type: normalizeImageMimeType(params.mimeType),
            data: params.base64Data,
          },
        },
        { type: 'text', text: prompt },
      ],
      jsonShapeHint: `{
  "summary": "string",
  "observations": "string",
  "possibleExplanations": "string",
  "limitations": "string",
  "warningSigns": "string",
  "nextSteps": "string",
  "specialist": "string",
  "riskLevel": "low | moderate | urgent | emergency",
  "disclaimer": "string"
}`,
    });
  } else {
    const ai = getAiClient();
    const response = await generateWithModelFallback(ai, {
      contents: {
        parts: [
          { inlineData: { mimeType: params.mimeType, data: params.base64Data } },
          { text: prompt },
        ],
      },
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: { type: Type.STRING },
            observations: { type: Type.STRING },
            possibleExplanations: { type: Type.STRING },
            limitations: { type: Type.STRING },
            warningSigns: { type: Type.STRING },
            nextSteps: { type: Type.STRING },
            specialist: { type: Type.STRING },
            riskLevel: { type: Type.STRING },
            disclaimer: { type: Type.STRING },
          },
          required: [
            'summary',
            'observations',
            'possibleExplanations',
            'limitations',
            'warningSigns',
            'nextSteps',
            'specialist',
            'riskLevel',
            'disclaimer',
          ],
        },
      },
    });
    rawText = response.text;
  }

  const parsed = safeJsonParse<MultimodalAnalysisOutput>(rawText, {
    summary: rawText || 'Image review completed.',
    observations: 'Unable to parse structured observations.',
    possibleExplanations: 'Consult a qualified clinician for visual interpretation.',
    limitations: 'Single 2D image cannot substitute for clinical examination or radiology review.',
    warningSigns: 'Seek prompt care if symptoms rapidly worsen.',
    nextSteps: 'Share this image with a licensed healthcare professional.',
    specialist: 'General Physician',
    riskLevel: 'moderate',
    disclaimer: 'Preliminary AI visual observation only — not a medical diagnosis.',
  });

  if (!['low', 'moderate', 'urgent', 'emergency'].includes(parsed.riskLevel)) {
    parsed.riskLevel = 'moderate';
  }
  return parsed;
}

export async function runMedicalVideoAnalysis(params: {
  frames: Array<{ mimeType: string; data: string }>;
  category: string;
  symptoms: string;
  language: SupportedLanguage;
}): Promise<MultimodalAnalysisOutput> {
  const prompt = `Video-Based Medical Observation Request
Assessment focus: ${params.category}
Number of sequential representative video frames provided: ${params.frames.length}
Patient-reported symptoms & context: ${params.symptoms || 'None provided'}

CRITICAL CONSTRAINTS:
- Describe ONLY externally observable motion, posture, alignment, skin/swelling changes, or visible repetitive movement across the frames.
- NEVER claim to detect every medical condition or infer internal organ/neurological diagnoses from external video.
- Explicitly explain limitations caused by lighting, camera angle, frame rate, video resolution, and absence of physical examination.
- NEVER provide emergency clearance based on video analysis.
- NEVER output invented confidence percentages.`;

  const systemInstruction = `${CORE_MEDICAL_SAFETY_SYSTEM_PROMPT}\n\n${getLanguageDirective(params.language)}`;
  let rawText: string | undefined;

  if (getActiveAiProvider() === 'anthropic') {
    const blocks: AnthropicContentBlock[] = [
      ...params.frames.map((frame) => ({
        type: 'image' as const,
        source: {
          type: 'base64' as const,
          media_type: normalizeImageMimeType(frame.mimeType),
          data: frame.data,
        },
      })),
      { type: 'text', text: prompt },
    ];
    rawText = await generateAnthropicJsonText({
      systemInstruction,
      userContent: blocks,
      jsonShapeHint: `{
  "summary": "string",
  "observations": "string",
  "possibleExplanations": "string",
  "limitations": "string",
  "warningSigns": "string",
  "nextSteps": "string",
  "specialist": "string",
  "riskLevel": "low | moderate | urgent | emergency",
  "disclaimer": "string"
}`,
    });
  } else {
    const ai = getAiClient();
    const parts = [
      ...params.frames.map((frame) => ({
        inlineData: { mimeType: frame.mimeType, data: frame.data },
      })),
      { text: prompt },
    ];

    const response = await generateWithModelFallback(ai, {
      contents: { parts },
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: { type: Type.STRING },
            observations: { type: Type.STRING },
            possibleExplanations: { type: Type.STRING },
            limitations: { type: Type.STRING },
            warningSigns: { type: Type.STRING },
            nextSteps: { type: Type.STRING },
            specialist: { type: Type.STRING },
            riskLevel: { type: Type.STRING },
            disclaimer: { type: Type.STRING },
          },
          required: [
            'summary',
            'observations',
            'possibleExplanations',
            'limitations',
            'warningSigns',
            'nextSteps',
            'specialist',
            'riskLevel',
            'disclaimer',
          ],
        },
      },
    });
    rawText = response.text;
  }

  const parsed = safeJsonParse<MultimodalAnalysisOutput>(rawText, {
    summary: rawText || 'Video frame observation completed.',
    observations: 'Unable to parse structured observations.',
    possibleExplanations: 'Consult a clinician for movement or visual assessment.',
    limitations: 'Video frame analysis is limited by lighting, angle, frame sampling, and lack of physical exam.',
    warningSigns: 'Seek immediate emergency care (112 in India) for sudden weakness, falls, or acute distress.',
    nextSteps: 'Discuss this video with an appropriate licensed specialist.',
    specialist: 'General Physician',
    riskLevel: 'moderate',
    disclaimer: 'Preliminary AI video observation only — never emergency clearance or clinical diagnosis.',
  });

  if (!['low', 'moderate', 'urgent', 'emergency'].includes(parsed.riskLevel)) {
    parsed.riskLevel = 'moderate';
  }
  return parsed;
}

export interface ReportTableRow {
  testName: string;
  patientValue: string;
  referenceRange: string;
  reportStatus: 'Normal' | 'High' | 'Low' | 'Borderline' | 'Not Stated';
  explanation: string;
}

export interface MedicalReportOutput {
  summary: string;
  reportCategory: string;
  structuredRows: ReportTableRow[];
  abnormalHighlights: string;
  missingOrUnreadable: string;
  possibleExplanations: string;
  warningSigns: string;
  nextSteps: string;
  specialist: string;
  riskLevel: 'low' | 'moderate' | 'urgent' | 'emergency';
  disclaimer: string;
}

export async function runMedicalReportAnalysis(params: {
  base64Data: string;
  mimeType: string;
  reportType: string;
  notes: string;
  language: SupportedLanguage;
}): Promise<MedicalReportOutput> {
  const prompt = `Medical Document & Laboratory Report Analysis Request
User-selected report type: ${params.reportType || 'General Medical Document'}
Patient notes: ${params.notes || 'None provided'}

INSTRUCTIONS:
1. Carefully read and extract all readable laboratory tests, measured values, units, and printed laboratory reference ranges from the uploaded document/image.
2. NEVER invent missing reference ranges! If a reference range is not printed on the report, write "Not printed on report" for referenceRange and "Not Stated" for reportStatus.
3. Highlight values explicitly marked High or Low by the laboratory.
4. Explain medical terms and what abnormal values may generally indicate in simple language.
5. Clearly list any blurry, missing, or unreadable sections in missingOrUnreadable.
6. Emphasize that lab values must always be interpreted alongside symptoms, medical history, and a licensed doctor's clinical judgment.`;

  const systemInstruction = `${CORE_MEDICAL_SAFETY_SYSTEM_PROMPT}\n\n${getLanguageDirective(params.language)}`;
  let rawText: string | undefined;

  if (getActiveAiProvider() === 'anthropic') {
    const docBlock: AnthropicContentBlock =
      params.mimeType === 'text/plain'
        ? {
            type: 'text',
            text: `Uploaded Report Text:\n${Buffer.from(params.base64Data, 'base64').toString('utf8')}`,
          }
        : params.mimeType === 'application/pdf'
        ? {
            type: 'document',
            source: {
              type: 'base64',
              media_type: 'application/pdf',
              data: params.base64Data,
            },
          }
        : {
            type: 'image',
            source: {
              type: 'base64',
              media_type: normalizeImageMimeType(params.mimeType),
              data: params.base64Data,
            },
          };

    rawText = await generateAnthropicJsonText({
      systemInstruction,
      userContent: [docBlock, { type: 'text', text: prompt }],
      maxTokens: 3200,
      jsonShapeHint: `{
  "summary": "string",
  "reportCategory": "string",
  "structuredRows": [
    {
      "testName": "string",
      "patientValue": "string",
      "referenceRange": "string",
      "reportStatus": "Normal | High | Low | Borderline | Not Stated",
      "explanation": "string"
    }
  ],
  "abnormalHighlights": "string",
  "missingOrUnreadable": "string",
  "possibleExplanations": "string",
  "warningSigns": "string",
  "nextSteps": "string",
  "specialist": "string",
  "riskLevel": "low | moderate | urgent | emergency",
  "disclaimer": "string"
}`,
    });
  } else {
    const ai = getAiClient();
    const contentPart =
      params.mimeType === 'text/plain'
        ? { text: `Uploaded Report Text:\n${Buffer.from(params.base64Data, 'base64').toString('utf8')}` }
        : { inlineData: { mimeType: params.mimeType, data: params.base64Data } };

    const response = await generateWithModelFallback(ai, {
      contents: {
        parts: [contentPart, { text: prompt }],
      },
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: { type: Type.STRING },
            reportCategory: { type: Type.STRING },
            structuredRows: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  testName: { type: Type.STRING },
                  patientValue: { type: Type.STRING },
                  referenceRange: { type: Type.STRING },
                  reportStatus: { type: Type.STRING },
                  explanation: { type: Type.STRING },
                },
                required: ['testName', 'patientValue', 'referenceRange', 'reportStatus', 'explanation'],
              },
            },
            abnormalHighlights: { type: Type.STRING },
            missingOrUnreadable: { type: Type.STRING },
            possibleExplanations: { type: Type.STRING },
            warningSigns: { type: Type.STRING },
            nextSteps: { type: Type.STRING },
            specialist: { type: Type.STRING },
            riskLevel: { type: Type.STRING },
            disclaimer: { type: Type.STRING },
          },
          required: [
            'summary',
            'reportCategory',
            'structuredRows',
            'abnormalHighlights',
            'missingOrUnreadable',
            'possibleExplanations',
            'warningSigns',
            'nextSteps',
            'specialist',
            'riskLevel',
            'disclaimer',
          ],
        },
      },
    });
    rawText = response.text;
  }

  const parsed = safeJsonParse<MedicalReportOutput>(rawText, {
    summary: rawText || 'Report analyzed.',
    reportCategory: params.reportType || 'Medical Report',
    structuredRows: [],
    abnormalHighlights: 'No structured values extracted.',
    missingOrUnreadable: 'Document structure could not be fully parsed.',
    possibleExplanations: 'Review full report with your ordering physician.',
    warningSigns: 'Seek prompt care for critically abnormal lab findings or acute symptoms.',
    nextSteps: 'Discuss every lab result with your doctor.',
    specialist: 'General Physician',
    riskLevel: 'moderate',
    disclaimer: 'AI report explanation is educational only and must be reviewed by a licensed clinician.',
  });

  if (!['low', 'moderate', 'urgent', 'emergency'].includes(parsed.riskLevel)) {
    parsed.riskLevel = 'moderate';
  }
  return parsed;
}

export interface MedicationEducationOutput {
  medicationName: string;
  purpose: string;
  commonSideEffects: string[];
  commonPrecautions: string[];
  interactionsToReview: string[];
  whenToSeekCare: string;
  disclaimer: string;
}

export async function runMedicationEducation(params: {
  medicationName: string;
  dosage?: string;
  language: SupportedLanguage;
}): Promise<MedicationEducationOutput> {
  const prompt = `Provide general, patient-friendly educational information about the medicine: "${params.medicationName}"${params.dosage ? ` (user noted dosage on their prescription: ${params.dosage})` : ''}.

STRICT RULES:
- Clearly state general purpose, common side effects, common precautions, and important interaction categories that require pharmacist or doctor review.
- NEVER prescribe, adjust, substitute, or recommend stopping any dosage.
- Clearly distinguish this AI-generated educational overview from the user's actual prescription.`;

  const systemInstruction = `${CORE_MEDICAL_SAFETY_SYSTEM_PROMPT}\n\n${getLanguageDirective(params.language)}`;
  let rawText: string | undefined;

  if (getActiveAiProvider() === 'anthropic') {
    rawText = await generateAnthropicJsonText({
      systemInstruction,
      userContent: prompt,
      jsonShapeHint: `{
  "medicationName": "string",
  "purpose": "string",
  "commonSideEffects": ["string"],
  "commonPrecautions": ["string"],
  "interactionsToReview": ["string"],
  "whenToSeekCare": "string",
  "disclaimer": "string"
}`,
    });
  } else {
    const ai = getAiClient();
    const response = await generateWithModelFallback(ai, {
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            medicationName: { type: Type.STRING },
            purpose: { type: Type.STRING },
            commonSideEffects: { type: Type.ARRAY, items: { type: Type.STRING } },
            commonPrecautions: { type: Type.ARRAY, items: { type: Type.STRING } },
            interactionsToReview: { type: Type.ARRAY, items: { type: Type.STRING } },
            whenToSeekCare: { type: Type.STRING },
            disclaimer: { type: Type.STRING },
          },
          required: [
            'medicationName',
            'purpose',
            'commonSideEffects',
            'commonPrecautions',
            'interactionsToReview',
            'whenToSeekCare',
            'disclaimer',
          ],
        },
      },
    });
    rawText = response.text;
  }

  return safeJsonParse<MedicationEducationOutput>(rawText, {
    medicationName: params.medicationName,
    purpose: 'General medication reference unavailable; please consult your pharmacist.',
    commonSideEffects: [],
    commonPrecautions: ['Follow the exact instructions written by your prescribing doctor.'],
    interactionsToReview: ['Ask a pharmacist to check interactions with your current medicines and supplements.'],
    whenToSeekCare: 'Seek urgent care for signs of allergic reaction such as swelling, hives, or difficulty breathing.',
    disclaimer: 'AI educational summary only — never change or stop a prescribed medicine without consulting your doctor.',
  });
}

export async function runGeminiTts(params: {
  text: string;
  language: SupportedLanguage;
}): Promise<string | null> {
  const ttsAi = getTtsClient();
  const clipped = params.text.slice(0, 1200);
  const style =
    params.language === 'hi'
      ? 'Calm, warm, clear Indian healthcare assistant speaking natural Hindi'
      : params.language === 'hinglish'
      ? 'Calm, reassuring Indian healthcare assistant speaking clear Hinglish'
      : 'Calm, empathetic, clear medical assistant speaking plain English';

  const response = await withRetry(() =>
    ttsAi.models.generateContent({
      model: TTS_MODEL,
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: clipped,
              speechMetadata: { style },
            },
          ],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: 'Kore' },
          },
        },
      },
    })
  );

  return response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data ?? null;
}

export async function runGeminiTranscribe(params: {
  base64Data: string;
  mimeType: string;
  language: SupportedLanguage;
}): Promise<string> {
  const ai = getAiClient();
  const langHint =
    params.language === 'hi'
      ? 'Transcribe this spoken medical question accurately in Hindi (Devanagari script).'
      : params.language === 'hinglish'
      ? 'Transcribe this spoken medical question accurately in Hinglish (Roman script).'
      : 'Transcribe this spoken medical question accurately in English (supporting Indian English accents).';

  const response = await generateWithModelFallback(
    ai,
    {
      contents: {
        parts: [
          { inlineData: { mimeType: params.mimeType, data: params.base64Data } },
          { text: langHint },
        ],
      },
    },
    TRANSCRIBE_MODEL
  );

  return (response.text || '').trim();
}
