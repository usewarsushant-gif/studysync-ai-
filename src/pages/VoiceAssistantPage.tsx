import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Loader2,
  Mic,
  MicOff,
  Send,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { apiClient } from '../services/apiClient';
import type { VoiceLogItem } from '../types';

interface SpeechRecognitionAlternative {
  transcript: string;
}

interface SpeechRecognitionResult {
  isFinal: boolean;
  0: SpeechRecognitionAlternative;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResult>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechWindow = Window & {
  SpeechRecognition?: new () => SpeechRecognitionLike;
  webkitSpeechRecognition?: new () => SpeechRecognitionLike;
};

export function VoiceAssistantPage() {
  const [logs, setLogs] = useState<VoiceLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [listening, setListening] = useState(false);
  const [ttsEnabled, setTtsEnabled] = useState(true);
  const [speakingId, setSpeakingId] = useState<number | null>(null);
  const [transcript, setTranscript] = useState('');
  const [subjectName, setSubjectName] = useState('Operating Systems');
  const [error, setError] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const speechSupported =
    typeof window !== 'undefined' &&
    Boolean(
      (window as SpeechWindow).SpeechRecognition ||
        (window as SpeechWindow).webkitSpeechRecognition
    );

  const ttsSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.getVoiceLogs();
      setLogs(res.logs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load voice logs.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLogs();
    return () => {
      recognitionRef.current?.stop();
      if (ttsSupported) window.speechSynthesis.cancel();
    };
  }, [loadLogs, ttsSupported]);

  const speakText = (text: string, logId?: number) => {
    if (!ttsSupported) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 1.02;
    utter.onstart = () => setSpeakingId(logId ?? -1);
    utter.onend = () => setSpeakingId(null);
    utter.onerror = () => setSpeakingId(null);
    window.speechSynthesis.speak(utter);
  };

  const stopSpeech = () => {
    if (!ttsSupported) return;
    window.speechSynthesis.cancel();
    setSpeakingId(null);
  };

  const startVoiceCapture = () => {
    setError(null);
    const w = window as SpeechWindow;
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) {
      setError('Speech recognition is not supported in this browser. Use text input below.');
      return;
    }

    try {
      const rec = new Ctor();
      rec.lang = 'en-US';
      rec.interimResults = true;
      rec.continuous = false;

      rec.onresult = (event) => {
        let combined = '';
        for (let i = 0; i < event.results.length; i++) {
          combined += event.results[i][0].transcript + ' ';
        }
        setTranscript(combined.trim());
      };

      rec.onerror = (ev) => {
        setListening(false);
        if (ev.error === 'not-allowed') {
          setError('Microphone permission denied. Allow mic access or type your question below.');
        } else {
          setError(`Voice capture error: ${ev.error}. You can still type your question below.`);
        }
      };

      rec.onend = () => {
        setListening(false);
      };

      recognitionRef.current = rec;
      rec.start();
      setListening(true);
    } catch {
      setListening(false);
      setError('Could not access microphone. Please use the text input fallback.');
    }
  };

  const stopVoiceCapture = () => {
    recognitionRef.current?.stop();
    setListening(false);
  };

  const handleSubmitQuestion = async (mode: 'voice' | 'text') => {
    const clean = transcript.trim();
    if (clean.length < 2) return;
    setSending(true);
    setError(null);
    try {
      const res = await apiClient.askVoiceAssistant({
        transcript: clean,
        inputMode: mode,
        ttsUsed: ttsEnabled,
        subjectName: subjectName.trim() || 'General',
      });
      setLogs((prev) => [res.log, ...prev]);
      setTranscript('');
      if (ttsEnabled) {
        speakText(res.log.aiResponse, res.log.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to get AI voice response.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-100">
            AI Voice Learning Assistant
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Ask spoken academic questions via Web Speech recognition, review the transcript, and listen to spoken Gemini answers via Text-to-Speech.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            if (ttsEnabled) stopSpeech();
            setTtsEnabled((v) => !v);
          }}
          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-xs font-medium whitespace-nowrap ${
            ttsEnabled
              ? 'bg-blue-600/15 border-blue-500/30 text-blue-300'
              : 'bg-[#111827] border-slate-800 text-slate-400'
          }`}
        >
          {ttsEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          <span>{ttsEnabled ? 'Spoken Playback On' : 'Spoken Playback Muted'}</span>
        </button>
      </div>

      {!speechSupported && (
        <div className="p-3.5 rounded-xl bg-amber-950/30 border border-amber-800/60 text-xs text-amber-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>
            Web Speech recognition (`SpeechRecognition`) is unavailable in this browser. The text input fallback and Text-to-Speech playback remain fully functional.
          </span>
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-950/30 border border-rose-800/70 text-xs text-rose-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Voice Control & Transcript Workbench */}
      <section className="bg-[#111827] border border-slate-800/90 rounded-xl p-6 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
          <div>
            <label className="block text-xs text-slate-400 mb-1">Subject Context</label>
            <input
              type="text"
              value={subjectName}
              onChange={(e) => setSubjectName(e.target.value)}
              placeholder="e.g., Operating Systems, DBMS"
              className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100"
            />
          </div>

          <div className="md:col-span-2 flex flex-wrap items-center gap-3">
            {!listening ? (
              <button
                type="button"
                disabled={!speechSupported || sending}
                onClick={startVoiceCapture}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-xs font-medium text-white whitespace-nowrap"
              >
                <Mic className="w-4 h-4" />
                <span>Start Listening</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={stopVoiceCapture}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-medium text-white whitespace-nowrap"
              >
                <MicOff className="w-4 h-4" />
                <span>Stop Listening</span>
              </button>
            )}

            {speakingId !== null && (
              <button
                type="button"
                onClick={stopSpeech}
                className="inline-flex items-center gap-2 px-3 py-2.5 rounded-lg bg-[#0A0F1E] border border-slate-700 text-xs text-slate-200 whitespace-nowrap"
              >
                <VolumeX className="w-4 h-4 text-amber-400" />
                <span>Stop Audio</span>
              </button>
            )}
          </div>
        </div>

        <div>
          <label className="block text-xs text-slate-400 mb-1.5">
            Live Transcript / Question Input
          </label>
          <textarea
            rows={3}
            value={transcript}
            onChange={(e) => setTranscript(e.target.value)}
            placeholder={
              listening
                ? 'Listening to your microphone...'
                : 'Click "Start Listening" to speak, or type a question directly...'
            }
            className="w-full p-3 rounded-lg bg-[#0A0F1E] border border-slate-800 text-sm text-slate-100 focus:outline-none focus:border-blue-500"
          />
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            disabled={sending || transcript.trim().length < 2}
            onClick={() => void handleSubmitQuestion(speechSupported ? 'voice' : 'text')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-xs font-medium text-white whitespace-nowrap"
          >
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            <span>{sending ? 'Generating Answer...' : 'Ask StudySync Voice Tutor'}</span>
          </button>
        </div>
      </section>

      {/* Persisted Voice Q&A History */}
      <section className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-4">
        <h3 className="text-sm font-semibold text-slate-100">Voice &amp; Audio Q&amp;A History</h3>
        {loading ? (
          <p className="text-xs text-slate-400">Loading voice history...</p>
        ) : logs.length === 0 ? (
          <p className="text-xs text-slate-500 py-6 text-center">
            No voice interactions logged yet. Ask your first question above.
          </p>
        ) : (
          <div className="divide-y divide-slate-800/80">
            {logs.map((log) => (
              <div key={log.id} className="py-4 first:pt-0 last:pb-0 space-y-2">
                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                  <span>
                    {log.subjectName} · {log.inputMode === 'voice' ? 'Voice Input' : 'Text Fallback'}
                  </span>
                  <span className="font-mono tabular-nums">
                    {new Date(log.createdAt).toLocaleString()}
                  </span>
                </div>
                <p className="text-xs font-medium text-blue-300">Q: {log.transcript}</p>
                <p className="text-xs text-slate-200 leading-relaxed">{log.aiResponse}</p>
                {ttsSupported && (
                  <button
                    type="button"
                    onClick={() => speakText(log.aiResponse, log.id)}
                    className="inline-flex items-center gap-1.5 text-[11px] text-slate-400 hover:text-blue-400"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>{speakingId === log.id ? 'Speaking...' : 'Read Aloud'}</span>
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
