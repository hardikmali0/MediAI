import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AppShell } from './components/AppShell';
import { LandingPage } from './pages/LandingPage';
import { DashboardPage } from './pages/DashboardPage';
import { MediAIChatbotPage } from './pages/MediAIChatbotPage';
import { SymptomCheckerPage } from './pages/SymptomCheckerPage';
import { ImageAnalyzerPage } from './pages/ImageAnalyzerPage';
import { VideoAnalyzerPage } from './pages/VideoAnalyzerPage';
import { ReportAnalyzerPage } from './pages/ReportAnalyzerPage';
import { MedicalHistoryPage } from './pages/MedicalHistoryPage';
import { HealthRecordsPage } from './pages/HealthRecordsPage';
import { MedicationsPage } from './pages/MedicationsPage';
import { VoiceAssistantPage } from './pages/VoiceAssistantPage';
import { FindDoctorPage } from './pages/FindDoctorPage';
import { AppointmentsPage } from './pages/AppointmentsPage';
import {
  VideoConsultationPage,
  type VideoConsultationLaunchContext,
} from './pages/VideoConsultationPage';
import { EmergencyPage } from './pages/EmergencyPage';
import { PatientProfilePage } from './pages/PatientProfilePage';
import { SettingsPage } from './pages/SettingsPage';
import { PrivacySecurityPage } from './pages/PrivacySecurityPage';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import type { PageRoute } from './types/medical';

function readInviteParams(): VideoConsultationLaunchContext | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('videoRoom')?.trim().toUpperCase();
    if (!code) return null;
    const rawRole = params.get('role');
    return {
      roomCode: code,
      role: rawRole === 'patient' ? 'patient' : 'provider',
    };
  } catch {
    return null;
  }
}

function MediAIRouter() {
  const { authReady } = useAuth();
  const initialInvite = readInviteParams();
  const [route, setRoute] = useState<PageRoute>(
    initialInvite ? 'video-consultation' : 'landing'
  );
  const [videoLaunchContext, setVideoLaunchContext] =
    useState<VideoConsultationLaunchContext | null>(initialInvite);

  const handleNavigate = (next: PageRoute) => {
    setRoute(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleLaunchVideoConsultation = (ctx?: VideoConsultationLaunchContext) => {
    setVideoLaunchContext(ctx ?? null);
    handleNavigate('video-consultation');
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center">
        <div className="flex items-center gap-3 text-sm text-slate-600">
          <Loader2 className="w-5 h-5 animate-spin text-[#0891B2]" />
          <span>Loading MediAI workspace...</span>
        </div>
      </div>
    );
  }

  if (route === 'landing') {
    return <LandingPage onNavigate={handleNavigate} />;
  }

  return (
    <AppShell currentRoute={route} onNavigate={handleNavigate}>
      {route === 'dashboard' && (
        <DashboardPage
          onNavigate={handleNavigate}
          onLaunchVideoConsultation={handleLaunchVideoConsultation}
        />
      )}
      {route === 'chatbot' && <MediAIChatbotPage onNavigate={handleNavigate} />}
      {route === 'symptom-checker' && <SymptomCheckerPage onNavigate={handleNavigate} />}
      {route === 'image-analyzer' && <ImageAnalyzerPage onNavigate={handleNavigate} />}
      {route === 'video-analyzer' && <VideoAnalyzerPage onNavigate={handleNavigate} />}
      {route === 'report-analyzer' && <ReportAnalyzerPage />}
      {route === 'medical-history' && <MedicalHistoryPage />}
      {route === 'health-records' && <HealthRecordsPage />}
      {route === 'medications' && <MedicationsPage />}
      {route === 'voice-assistant' && <VoiceAssistantPage onNavigate={handleNavigate} />}
      {route === 'find-doctor' && <FindDoctorPage onNavigate={handleNavigate} />}
      {route === 'appointments' && (
        <AppointmentsPage onLaunchVideoConsultation={handleLaunchVideoConsultation} />
      )}
      {route === 'video-consultation' && (
        <VideoConsultationPage
          onNavigate={handleNavigate}
          launchContext={videoLaunchContext}
        />
      )}
      {route === 'emergency' && <EmergencyPage />}
      {route === 'profile' && <PatientProfilePage />}
      {route === 'settings' && <SettingsPage />}
      {route === 'privacy' && <PrivacySecurityPage />}
      {route === 'admin' && <AdminDashboardPage />}
    </AppShell>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <MediAIRouter />
      </AuthProvider>
    </ErrorBoundary>
  );
}
