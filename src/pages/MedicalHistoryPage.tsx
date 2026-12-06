import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Download,
  FileSearch,
  History,
  Image as ImageIcon,
  MessageSquareHeart,
  Trash2,
  Video,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  deleteClinicalAnalysis,
  deleteConsultation,
  formatFirestoreDate,
  listClinicalAnalyses,
  listConsultations,
} from '../lib/firestore';
import type { ClinicalAnalysisRecord, ConsultationRecord } from '../types/medical';

type FilterType = 'all' | 'consultation' | 'image' | 'video' | 'report' | 'symptom';

export const MedicalHistoryPage: React.FC = () => {
  const { user } = useAuth();
  const [consultations, setConsultations] = useState<ConsultationRecord[]>([]);
  const [analyses, setAnalyses] = useState<ClinicalAnalysisRecord[]>([]);
  const [filter, setFilter] = useState<FilterType>('all');
  const [loading, setLoading] = useState(true);
  const [selectedAnalysis, setSelectedAnalysis] = useState<ClinicalAnalysisRecord | null>(null);
  const [selectedConsultation, setSelectedConsultation] = useState<ConsultationRecord | null>(null);

  const loadHistory = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [cons, anas] = await Promise.all([
        listConsultations(user.uid),
        listClinicalAnalyses(user.uid),
      ]);
      setConsultations(cons);
      setAnalyses(anas);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const timeline = useMemo(() => {
    const items: Array<
      | { kind: 'consultation'; id: string; title: string; subtitle: string; date: string; data: ConsultationRecord }
      | { kind: 'analysis'; id: string; analysisType: ClinicalAnalysisRecord['analysisType']; title: string; subtitle: string; date: string; data: ClinicalAnalysisRecord }
    > = [];

    if (filter === 'all' || filter === 'consultation') {
      consultations.forEach((c) =>
        items.push({
          kind: 'consultation',
          id: c.id,
          title: c.title,
          subtitle: `${c.mode === 'voice' ? 'Voice Consultation' : 'Medi AI Chat'} · ${c.specialist} · Concern: ${c.riskLevel}`,
          date: formatFirestoreDate(c.createdAt),
          data: c,
        })
      );
    }

    analyses.forEach((a) => {
      if (filter === 'all' || filter === a.analysisType) {
        items.push({
          kind: 'analysis',
          id: a.id,
          analysisType: a.analysisType,
          title: a.title,
          subtitle: `${a.analysisType.toUpperCase()} · ${a.specialist} · Concern: ${a.riskLevel}`,
          date: formatFirestoreDate(a.createdAt),
          data: a,
        });
      }
    });

    return items;
  }, [consultations, analyses, filter]);

  const handleDelete = async (kind: 'consultation' | 'analysis', id: string) => {
    if (!user) return;
    if (kind === 'consultation') {
      await deleteConsultation(user.uid, id);
      if (selectedConsultation?.id === id) setSelectedConsultation(null);
    } else {
      await deleteClinicalAnalysis(user.uid, id);
      if (selectedAnalysis?.id === id) setSelectedAnalysis(null);
    }
    await loadHistory();
  };

  const downloadAnalysis = (a: ClinicalAnalysisRecord) => {
    const text = [
      `MediAI Saved Analysis — ${a.title}`,
      `Type: ${a.analysisType.toUpperCase()} (${a.category})`,
      `Specialist: ${a.specialist} | Concern Level: ${a.riskLevel}`,
      '',
      `Summary:\n${a.summary}`,
      '',
      `Observations:\n${a.observations}`,
      '',
      `Possible Explanations:\n${a.possibleExplanations}`,
      '',
      `Warning Signs:\n${a.warningSigns}`,
      '',
      `Next Steps:\n${a.nextSteps}`,
      '',
      `Limitations:\n${a.limitations}`,
    ].join('\n');
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `mediai-${a.analysisType}-${a.id}.txt`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-950">Chronological Medical History</h2>
          <p className="text-sm text-slate-600 mt-1">
            Review, export, or delete your saved Medi AI consultations, symptom checks, image/video observations, and lab report breakdowns.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200">
          {(
            [
              ['all', 'All'],
              ['consultation', 'Chats'],
              ['report', 'Reports'],
              ['image', 'Images'],
              ['video', 'Videos'],
              ['symptom', 'Symptoms'],
            ] as Array<[FilterType, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                filter === key ? 'bg-white text-[#0B1F3A] shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700">Saved Timeline</span>
            <span className="text-xs font-mono text-slate-500">{timeline.length} entries</span>
          </div>

          {loading ? (
            <div className="p-6 text-xs text-slate-500">Loading medical history...</div>
          ) : timeline.length === 0 ? (
            <div className="p-10 text-center">
              <History className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              <p className="text-sm font-medium text-slate-700">No history items found</p>
              <p className="text-xs text-slate-500 mt-1">
                Save an AI chat, symptom assessment, report, image, or video analysis to populate your timeline.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-[600px] overflow-y-auto">
              {timeline.map((item) => {
                const isSelected =
                  (item.kind === 'analysis' && selectedAnalysis?.id === item.id) ||
                  (item.kind === 'consultation' && selectedConsultation?.id === item.id);
                return (
                  <div
                    key={`${item.kind}_${item.id}`}
                    className={`p-4 flex items-start justify-between gap-3 cursor-pointer transition-colors ${
                      isSelected ? 'bg-sky-50/70' : 'hover:bg-slate-50'
                    }`}
                    onClick={() => {
                      if (item.kind === 'analysis') {
                        setSelectedAnalysis(item.data);
                        setSelectedConsultation(null);
                      } else {
                        setSelectedConsultation(item.data);
                        setSelectedAnalysis(null);
                      }
                    }}
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="mt-0.5 text-[#0891B2] shrink-0">
                        {item.kind === 'consultation' ? (
                          <MessageSquareHeart className="w-4 h-4" />
                        ) : item.analysisType === 'image' ? (
                          <ImageIcon className="w-4 h-4" />
                        ) : item.analysisType === 'video' ? (
                          <Video className="w-4 h-4" />
                        ) : item.analysisType === 'report' ? (
                          <FileSearch className="w-4 h-4" />
                        ) : (
                          <Activity className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate">{item.title}</p>
                        <p className="text-xs text-slate-500 mt-0.5">{item.subtitle}</p>
                        <p className="text-[11px] font-mono text-slate-400 mt-1">{item.date}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDelete(item.kind, item.id);
                      }}
                      className="p-1.5 text-slate-400 hover:text-red-600 rounded-md shrink-0"
                      aria-label="Delete history item"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
          {selectedAnalysis ? (
            <div className="space-y-5">
              <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200">
                <div>
                  <p className="text-xs text-slate-500">
                    {selectedAnalysis.analysisType.toUpperCase()} · {selectedAnalysis.category} · {formatFirestoreDate(selectedAnalysis.createdAt)}
                  </p>
                  <h3 className="text-lg font-bold text-slate-950 mt-0.5">{selectedAnalysis.title}</h3>
                  <p className="text-xs text-slate-600 mt-1">
                    Suggested Specialist: <strong>{selectedAnalysis.specialist}</strong> · Concern: {selectedAnalysis.riskLevel.toUpperCase()}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => downloadAnalysis(selectedAnalysis)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download
                </button>
              </div>

              <div className="space-y-4 text-sm text-slate-700 leading-relaxed">
                <div>
                  <h4 className="text-xs font-semibold text-[#0B1F3A] mb-1">Summary</h4>
                  <p>{selectedAnalysis.summary}</p>
                </div>
                <div>
                  <h4 className="text-xs font-semibold text-[#0B1F3A] mb-1">Observations</h4>
                  <p className="whitespace-pre-line">{selectedAnalysis.observations}</p>
                </div>
                <div>
                  <h4 className="text-xs font-semibold text-[#0B1F3A] mb-1">Possible Explanations</h4>
                  <p className="whitespace-pre-line">{selectedAnalysis.possibleExplanations}</p>
                </div>

                {selectedAnalysis.structuredRows && selectedAnalysis.structuredRows.length > 0 && (
                  <div className="overflow-x-auto border border-slate-200 rounded-lg">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200">
                        <tr>
                          <th className="py-2 px-3">Test</th>
                          <th className="py-2 px-3">Value</th>
                          <th className="py-2 px-3">Range</th>
                          <th className="py-2 px-3">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {selectedAnalysis.structuredRows.map((row, idx) => (
                          <tr key={idx}>
                            <td className="py-2 px-3 font-medium">{row.testName}</td>
                            <td className="py-2 px-3 font-mono tabular-nums">{row.patientValue}</td>
                            <td className="py-2 px-3 font-mono tabular-nums text-slate-500">{row.referenceRange}</td>
                            <td className="py-2 px-3">{row.reportStatus}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <div>
                  <h4 className="text-xs font-semibold text-[#0B1F3A] mb-1">Warning Signs</h4>
                  <p className="text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-3 text-xs">
                    {selectedAnalysis.warningSigns}
                  </p>
                </div>
                <div>
                  <h4 className="text-xs font-semibold text-[#0B1F3A] mb-1">Recommended Next Steps</h4>
                  <p className="whitespace-pre-line">{selectedAnalysis.nextSteps}</p>
                </div>
                <p className="text-xs text-slate-500 pt-2 border-t border-slate-200">
                  Limitations: {selectedAnalysis.limitations}
                </p>
              </div>
            </div>
          ) : selectedConsultation ? (
            <div className="space-y-4">
              <div className="pb-4 border-b border-slate-200">
                <p className="text-xs text-slate-500">
                  {selectedConsultation.mode.toUpperCase()} CONSULTATION · {formatFirestoreDate(selectedConsultation.createdAt)}
                </p>
                <h3 className="text-lg font-bold text-slate-950 mt-0.5">{selectedConsultation.title}</h3>
                <p className="text-xs text-slate-600 mt-1">
                  Specialist: <strong>{selectedConsultation.specialist}</strong> · Concern: {selectedConsultation.riskLevel.toUpperCase()}
                </p>
              </div>
              <div className="space-y-3 max-h-[460px] overflow-y-auto">
                {selectedConsultation.messages.map((m, i) => (
                  <div
                    key={i}
                    className={`p-3.5 rounded-lg text-sm ${
                      m.role === 'user'
                        ? 'bg-[#0B1F3A] text-white ml-8'
                        : 'bg-[#F8FAFC] border border-slate-200 text-slate-800 mr-4'
                    }`}
                  >
                    <p className="text-[11px] opacity-70 mb-1">
                      {m.role === 'user' ? 'You' : 'Medi AI'} · {m.timestamp}
                    </p>
                    <p className="leading-relaxed">{m.content}</p>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="h-full min-h-[340px] flex flex-col items-center justify-center text-center text-slate-500">
              <History className="w-9 h-9 text-slate-300 mb-2" />
              <p className="text-sm font-medium text-slate-700">Select an entry to inspect details</p>
              <p className="text-xs mt-1">All entries are privately owned and deletable anytime.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
