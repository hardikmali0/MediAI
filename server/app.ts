import 'dotenv/config';
import express from 'express';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import { z } from 'zod';
import {
  getActiveAiProvider,
  getActivePrimaryModel,
  isAnyAiConfigured,
  isGeminiConfigured,
  runGeminiTranscribe,
  runGeminiTts,
  runMedicalChat,
  runMedicalImageAnalysis,
  runMedicalReportAnalysis,
  runMedicalVideoAnalysis,
  runMedicationEducation,
  runSymptomAssessment,
} from './gemini.ts';
import { getAnthropicBaseUrl, isAnthropicConfigured } from './anthropic.ts';
import { detectEmergencyRedFlags, type SupportedLanguage } from './safety.ts';
import { getTelehealthStats } from './signaling.ts';
import { getLiveVoiceStats } from './liveVoice.ts';
import { attachEmailAuthRoutes, isResendConfigured } from './emailAuth.ts';

const IMAGE_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const REPORT_MIMES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'text/plain',
]);
const AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/mp3',
  'audio/mpeg',
  'audio/wav',
  'audio/ogg',
  'audio/mp4',
  'audio/x-m4a',
]);

const uploadImage = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (IMAGE_MIMES.has(file.mimetype)) cb(null, true);
    else cb(new Error('Unsupported image format. Please upload JPG, JPEG, PNG, or WEBP.'));
  },
});

const uploadReport = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (REPORT_MIMES.has(file.mimetype)) cb(null, true);
    else cb(new Error('Unsupported document format. Please upload PDF, JPG, PNG, WEBP, or TXT.'));
  },
});

const uploadAudio = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (AUDIO_MIMES.has(file.mimetype) || file.mimetype.startsWith('audio/')) cb(null, true);
    else cb(new Error('Unsupported audio format.'));
  },
});

const langSchema = z.enum(['en', 'hi', 'hinglish']).default('en');

const chatRequestSchema = z.object({
  message: z.string().trim().min(1).max(3000),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(3000),
      })
    )
    .max(16)
    .default([]),
  language: langSchema,
  patientContext: z.string().max(1500).optional(),
});

const symptomRequestSchema = z.object({
  symptoms: z.array(z.string().max(100)).max(25).default([]),
  freeText: z.string().max(2000).default(''),
  onset: z.string().max(200).default(''),
  severity: z.string().max(100).default(''),
  progression: z.string().max(120).default(''),
  frequency: z.string().max(120).default(''),
  associatedSymptoms: z.string().max(800).default(''),
  medicalHistory: z.string().max(1200).default(''),
  language: langSchema,
});

const videoFramesSchema = z.object({
  frames: z
    .array(
      z.object({
        mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
        data: z.string().min(100).max(2_500_000),
      })
    )
    .min(1)
    .max(6),
  category: z.string().trim().min(1).max(100),
  symptoms: z.string().max(1500).default(''),
  language: langSchema,
  consentConfirmed: z.literal(true),
});

const medicationRequestSchema = z.object({
  medicationName: z.string().trim().min(1).max(140),
  dosage: z.string().max(80).optional(),
  language: langSchema,
});

const ttsRequestSchema = z.object({
  text: z.string().trim().min(1).max(1500),
  language: langSchema,
});

const serverStartedAt = new Date().toISOString();
const serverStats = {
  totalAiRequests: 0,
  totalAiErrors: 0,
  emergencyInterceptions: 0,
};

function formatApiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : 'Unexpected server error';
  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED')) {
    return {
      status: 503,
      message:
        'Gemini AI authentication failed. Please verify your GEMINI_API_KEY in your server environment secrets.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message:
        'Gemini AI quota limit was reached. Please retry shortly or check your API quota.',
    };
  }
  if (raw.includes('UNAVAILABLE') || raw.includes('high demand') || raw.includes('"code":503')) {
    return {
      status: 503,
      message:
        'MediAI is temporarily experiencing high demand. Please wait a few seconds and send your question again.',
    };
  }
  if (
    raw.includes('GEMINI_API_KEY is ') ||
    raw.includes('ANTHROPIC_API_KEY is ') ||
    raw.includes('No AI API key is configured') ||
    raw.includes('Claude API authentication failed')
  ) {
    return { status: 503, message: raw };
  }
  // Avoid leaking raw JSON blobs from upstream SDK errors
  if (raw.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(raw) as { error?: { message?: string; code?: number } };
      if (parsed?.error?.message) {
        return {
          status: parsed.error.code && parsed.error.code >= 400 ? parsed.error.code : 502,
          message: parsed.error.message,
        };
      }
    } catch {
      // Fall through
    }
  }
  return { status: 500, message: raw };
}

export function createExpressApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);

  app.use(express.json({ limit: '16mb' }));
  app.use(express.urlencoded({ extended: true, limit: '16mb' }));

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'microphone=(self), camera=(self), display-capture=(self)');
    next();
  });

  const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: 'Too many requests from this session. Please wait a few minutes before retrying.',
    },
  });

  const aiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: 'AI analysis rate limit reached. Please pause briefly before sending more requests.',
    },
  });

  app.use('/api', apiLimiter);

  // 1. Health & System Diagnostics
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'operational',
      aiConfigured: isAnyAiConfigured(),
      activeProvider: getActiveAiProvider(),
      anthropicConfigured: isAnthropicConfigured(),
      geminiConfigured: isGeminiConfigured(),
      resendConfigured: isResendConfigured(),
      primaryModel: getActivePrimaryModel(),
      anthropicBaseUrl: isAnthropicConfigured() ? getAnthropicBaseUrl() : null,
      ttsModel: 'gemini-3.8-flash-lite-tts',
      transcribeModel: 'gemini-3.5-transcribe',
      rateLimitPer15Min: 60,
      startedAt: serverStartedAt,
      uptimeSeconds: Math.floor(process.uptime()),
      stats: serverStats,
      telehealth: getTelehealthStats(),
      liveVoice: {
        model: 'gemini-4-live',
        ...getLiveVoiceStats(),
      },
    });
  });

  // 1b. Workspace & Cloud SQL Patient/Admin Routes
  attachEmailAuthRoutes(app);

  // 2. Medi AI Intelligent Medical Chatbot
  app.post('/api/ai/chat', aiLimiter, async (req, res) => {
    const parsed = chatRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid chat payload. Please check your message and try again.' });
      return;
    }

    const { message, history, language, patientContext } = parsed.data;
    const started = Date.now();
    serverStats.totalAiRequests += 1;

    const emergency = detectEmergencyRedFlags(message, language);
    if (emergency.isEmergency) {
      serverStats.emergencyInterceptions += 1;
      res.json({
        isEmergency: true,
        emergency,
        latencyMs: Date.now() - started,
        data: {
          medicalAssessment: emergency.headline,
          symptomsIdentified: [emergency.matchedCategory || 'Red-flag symptom reported'],
          possibleCauses: ['Potentially life-threatening medical emergency requiring immediate clinical assessment.'],
          riskAssessment: 'EMERGENCY: Immediate medical attention is required.',
          riskLevel: 'emergency',
          recommendedNextSteps: emergency.immediateGuidance,
          medicalSpecialist: 'Emergency Medicine / Nearest Hospital ER',
          importantWarning: emergency.immediateGuidance[0],
          followUpQuestions: [],
          disclaimer: emergency.disclaimer,
        },
      });
      return;
    }

    try {
      const data = await runMedicalChat({ message, history, language, patientContext });
      res.json({
        isEmergency: data.riskLevel === 'emergency',
        emergency: data.riskLevel === 'emergency' ? detectEmergencyRedFlags('severe chest pain', language) : null,
        latencyMs: Date.now() - started,
        data,
      });
    } catch (err) {
      serverStats.totalAiErrors += 1;
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 3. AI Symptom Assessment Engine
  app.post('/api/ai/symptom-check', aiLimiter, async (req, res) => {
    const parsed = symptomRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid symptom assessment input.' });
      return;
    }

    const input = parsed.data;
    if (input.symptoms.length === 0 && !input.freeText.trim()) {
      res.status(400).json({ error: 'Please select at least one symptom or describe how you feel.' });
      return;
    }

    const started = Date.now();
    serverStats.totalAiRequests += 1;

    const combinedText = `${input.symptoms.join(' ')} ${input.freeText} ${input.associatedSymptoms}`;
    const emergency = detectEmergencyRedFlags(combinedText, input.language);
    if (emergency.isEmergency) {
      serverStats.emergencyInterceptions += 1;
      res.json({
        isEmergency: true,
        emergency,
        latencyMs: Date.now() - started,
        data: {
          summary: emergency.headline,
          symptomsReported: input.symptoms.length > 0 ? input.symptoms : [input.freeText.slice(0, 120)],
          possibleExplanations: ['Reported red-flag indicators require immediate emergency medical evaluation.'],
          riskIndicators: [emergency.matchedCategory || 'Life-threatening symptom indicator'],
          riskLevel: 'emergency',
          attentionLevel: 'EMERGENCY — Call 112 (India) or local emergency services immediately.',
          recommendedSpecialist: 'Emergency Medicine Department',
          doctorQuestions: ['Share exact symptom onset time and current medications with emergency responders.'],
          nextSteps: emergency.immediateGuidance,
          warningSigns: emergency.immediateGuidance[0],
          limitations: 'Emergency triage supersedes automated assessment.',
          disclaimer: emergency.disclaimer,
        },
      });
      return;
    }

    try {
      const data = await runSymptomAssessment(input);
      res.json({
        isEmergency: data.riskLevel === 'emergency',
        emergency: null,
        latencyMs: Date.now() - started,
        data,
      });
    } catch (err) {
      serverStats.totalAiErrors += 1;
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 4. Multimodal Medical Image Analysis
  app.post(
    '/api/ai/analyze-image',
    aiLimiter,
    uploadImage.single('image'),
    async (req, res) => {
      if (!req.file) {
        res.status(400).json({ error: 'Please upload a valid medical image (JPG, PNG, or WEBP).' });
        return;
      }

      const consent = req.body.consentConfirmed === 'true';
      if (!consent) {
        res.status(400).json({ error: 'Explicit patient consent is required before analyzing medical images.' });
        return;
      }

      const category = String(req.body.category || 'skin').slice(0, 40);
      const symptoms = String(req.body.symptoms || '').slice(0, 1500);
      const history = String(req.body.history || '').slice(0, 1500);
      const language = (langSchema.safeParse(req.body.language).data ?? 'en') as SupportedLanguage;

      const started = Date.now();
      serverStats.totalAiRequests += 1;

      const emergency = detectEmergencyRedFlags(symptoms, language);
      if (emergency.isEmergency) {
        serverStats.emergencyInterceptions += 1;
        res.json({
          isEmergency: true,
          emergency,
          latencyMs: Date.now() - started,
        });
        return;
      }

      try {
        const data = await runMedicalImageAnalysis({
          base64Data: req.file.buffer.toString('base64'),
          mimeType: req.file.mimetype,
          category,
          symptoms,
          history,
          language,
        });

        res.json({
          isEmergency: false,
          latencyMs: Date.now() - started,
          fileName: req.file.originalname,
          mimeType: req.file.mimetype,
          data,
        });
      } catch (err) {
        serverStats.totalAiErrors += 1;
        const formatted = formatApiError(err);
        res.status(formatted.status).json({ error: formatted.message });
      }
    }
  );

  // 5. Multimodal Medical Video Frame Analysis
  app.post('/api/ai/analyze-video', aiLimiter, async (req, res) => {
    const parsed = videoFramesSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid video frame payload. Please confirm consent and extract valid video frames.',
      });
      return;
    }

    const { frames, category, symptoms, language } = parsed.data;
    const started = Date.now();
    serverStats.totalAiRequests += 1;

    const emergency = detectEmergencyRedFlags(symptoms, language);
    if (emergency.isEmergency) {
      serverStats.emergencyInterceptions += 1;
      res.json({
        isEmergency: true,
        emergency,
        latencyMs: Date.now() - started,
      });
      return;
    }

    try {
      const data = await runMedicalVideoAnalysis({ frames, category, symptoms, language });
      res.json({
        isEmergency: false,
        latencyMs: Date.now() - started,
        framesAnalyzed: frames.length,
        data,
      });
    } catch (err) {
      serverStats.totalAiErrors += 1;
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 6. Medical Report & Document Analyzer
  app.post(
    '/api/ai/analyze-report',
    aiLimiter,
    uploadReport.single('document'),
    async (req, res) => {
      if (!req.file) {
        res.status(400).json({
          error: 'Please upload a valid medical document (PDF, JPG, PNG, WEBP, or TXT up to 10MB).',
        });
        return;
      }

      const consent = req.body.consentConfirmed === 'true';
      if (!consent) {
        res.status(400).json({ error: 'Explicit patient consent is required before analyzing medical reports.' });
        return;
      }

      const reportType = String(req.body.reportType || 'General Report').slice(0, 80);
      const notes = String(req.body.notes || '').slice(0, 1500);
      const language = (langSchema.safeParse(req.body.language).data ?? 'en') as SupportedLanguage;

      const started = Date.now();
      serverStats.totalAiRequests += 1;

      try {
        const data = await runMedicalReportAnalysis({
          base64Data: req.file.buffer.toString('base64'),
          mimeType: req.file.mimetype,
          reportType,
          notes,
          language,
        });

        res.json({
          latencyMs: Date.now() - started,
          fileName: req.file.originalname,
          mimeType: req.file.mimetype,
          data,
        });
      } catch (err) {
        serverStats.totalAiErrors += 1;
        const formatted = formatApiError(err);
        res.status(formatted.status).json({ error: formatted.message });
      }
    }
  );

  // 7. Medication Educational Information
  app.post('/api/ai/medication-info', aiLimiter, async (req, res) => {
    const parsed = medicationRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter a valid medication name.' });
      return;
    }

    const started = Date.now();
    serverStats.totalAiRequests += 1;

    try {
      const data = await runMedicationEducation(parsed.data);
      res.json({ latencyMs: Date.now() - started, data });
    } catch (err) {
      serverStats.totalAiErrors += 1;
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 8. Gemini Text-to-Speech (Voice Assistant)
  app.post('/api/ai/tts', aiLimiter, async (req, res) => {
    const parsed = ttsRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid TTS payload.' });
      return;
    }

    try {
      const audioBase64 = await runGeminiTts(parsed.data);
      if (!audioBase64) {
        res.status(502).json({ error: 'No audio stream returned from speech service.' });
        return;
      }
      res.json({ audioBase64, mimeType: 'audio/wav' });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 9. Gemini Audio Transcription (Voice Assistant)
  app.post('/api/ai/transcribe', aiLimiter, uploadAudio.single('audio'), async (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'Please provide an audio recording.' });
      return;
    }
    const language = (langSchema.safeParse(req.body.language).data ?? 'en') as SupportedLanguage;
    try {
      const transcript = await runGeminiTranscribe({
        base64Data: req.file.buffer.toString('base64'),
        mimeType: req.file.mimetype || 'audio/webm',
        language,
      });
      res.json({ transcript });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Multer & global API error handler
  app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({ error: 'Uploaded file exceeds the maximum allowed size limit.' });
        return;
      }
      res.status(400).json({ error: err.message });
      return;
    }
    if (err instanceof Error) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  });

  return app;
}
