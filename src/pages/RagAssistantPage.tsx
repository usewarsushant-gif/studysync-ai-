import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  FileText,
  MessageSquarePlus,
  Send,
  Sparkles,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { SimpleMarkdown } from '../components/SimpleMarkdown';
import { useAuth } from '../context/AuthContext';
import { apiClient } from '../services/apiClient';
import type { ConversationItem, DocumentItem } from '../types';

export function RagAssistantPage() {
  const { subjects } = useAuth();
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [activeConvId, setActiveConvId] = useState<number | null>(null);
  const [selectedDocId, setSelectedDocId] = useState<number | ''>('');
  const [selectedSubjectId, setSelectedSubjectId] = useState<number | ''>('');
  const [question, setQuestion] = useState('');
  const [followUps, setFollowUps] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadSubjectId, setUploadSubjectId] = useState<number | ''>('');
  const [error, setError] = useState<string | null>(null);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    try {
      const [docsRes, convRes] = await Promise.all([
        apiClient.listDocuments(),
        apiClient.listConversations(),
      ]);
      const docs = docsRes?.documents ?? [];
      const convs = convRes?.conversations ?? [];
      setDocuments(docs);
      setConversations(convs);
      if (convs.length > 0) {
        setActiveConvId((prev) => prev ?? convs[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load RAG workspace.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const activeConv = conversations.find((c) => c.id === activeConvId) ?? null;

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    setUploadSuccess(null);

    const formData = new FormData();
    formData.append('file', file);
    formData.append('title', uploadTitle.trim() || file.name.replace(/\.pdf$/i, ''));
    if (uploadSubjectId) {
      formData.append('subjectId', String(uploadSubjectId));
    }

    try {
      const res = await apiClient.uploadDocument(formData);
      const uploadedDoc = res?.document;
      if (!uploadedDoc) {
        throw new Error('Failed to upload PDF document. Please retry.');
      }
      setUploadTitle('');
      setUploadSuccess(
        `Indexed "${uploadedDoc.title}" (${res.chunkCount} semantic vector chunks stored in PostgreSQL).`
      );
      const docsRes = await apiClient.listDocuments();
      setDocuments(docsRes?.documents ?? []);
      setSelectedDocId(uploadedDoc.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PDF indexing failed.');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleSend = async (customPrompt?: string) => {
    const text = (customPrompt ?? question).trim();
    if (!text || sending) return;

    setSending(true);
    setError(null);
    setQuestion('');

    try {
      const res = await apiClient.sendRagChat({
        conversationId: activeConvId,
        documentId: selectedDocId === '' ? null : Number(selectedDocId),
        subjectId: selectedSubjectId === '' ? null : Number(selectedSubjectId),
        question: text,
      });

      setFollowUps(res.followUpQuestions ?? []);
      const convRes = await apiClient.listConversations();
      setConversations(convRes.conversations);
      setActiveConvId(res.conversationId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to query RAG Assistant.');
      setQuestion(text);
    } finally {
      setSending(false);
    }
  };

  const handleDeleteConv = async (id: number) => {
    await apiClient.deleteConversation(id);
    setConversations((prev) => prev.filter((c) => c.id !== id));
    if (activeConvId === id) {
      setActiveConvId(null);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left Sidebar: PDF Index & Chat History */}
      <div className="lg:col-span-4 space-y-5">
        <section className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3.5">
          <div className="flex items-center gap-2">
            <UploadCloud className="w-4 h-4 text-blue-400" />
            <h2 className="font-display text-sm font-semibold text-slate-100">
              Index PDF into Vector Store
            </h2>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            Upload lecture notes or textbooks (.pdf). Text is extracted per page, chunked, and embedded using Gemini Embeddings for cited retrieval.
          </p>

          <input
            type="text"
            value={uploadTitle}
            onChange={(e) => setUploadTitle(e.target.value)}
            placeholder="Optional document title (e.g., DBMS Unit 3)"
            className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
          />

          <select
            value={uploadSubjectId}
            onChange={(e) => setUploadSubjectId(e.target.value ? Number(e.target.value) : '')}
            className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100 focus:outline-none focus:border-blue-500"
          >
            <option value="">Link Subject (Optional)</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.code} · {s.name}
              </option>
            ))}
          </select>

          <label className="block w-full text-center px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white cursor-pointer transition-colors">
            {uploading ? 'Extracting & Embedding PDF...' : 'Select PDF File (.pdf)'}
            <input
              type="file"
              accept="application/pdf,.pdf"
              disabled={uploading}
              onChange={(e) => void handleUpload(e)}
              className="hidden"
            />
          </label>

          {uploadSuccess && (
            <p className="text-xs text-emerald-400 leading-relaxed">{uploadSuccess}</p>
          )}
        </section>

        <section className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-slate-100">
              Conversations
            </h3>
            <button
              type="button"
              onClick={() => {
                setActiveConvId(null);
                setFollowUps([]);
              }}
              className="inline-flex items-center gap-1 text-xs text-blue-400 hover:text-blue-300"
            >
              <MessageSquarePlus className="w-3.5 h-3.5" />
              <span>New</span>
            </button>
          </div>

          {loading ? (
            <div className="h-24 rounded-lg bg-[#0A0F1E] animate-pulse" />
          ) : conversations.length === 0 ? (
            <p className="text-xs text-slate-500">
              No saved RAG threads yet. Ask a question about your uploaded notes.
            </p>
          ) : (
            <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
              {conversations.map((c) => (
                <div
                  key={c.id}
                  className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                    c.id === activeConvId
                      ? 'bg-blue-600/15 text-blue-300 border border-blue-500/30'
                      : 'text-slate-300 hover:bg-slate-800/60 border border-transparent'
                  }`}
                  onClick={() => setActiveConvId(c.id)}
                >
                  <span className="truncate">{c.title}</span>
                  <button
                    type="button"
                    aria-label="Delete conversation"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleDeleteConv(c.id);
                    }}
                    className="text-slate-500 hover:text-rose-400 shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Right Main RAG Q&A Interface */}
      <div className="lg:col-span-8 bg-[#111827] border border-slate-800/90 rounded-xl flex flex-col min-h-[620px]">
        <div className="px-5 py-3.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-100">
              Retrieval-Augmented Academic Chat
            </h2>
            <p className="text-[11px] text-slate-400">
              Isolated to your personal vector store · Cosine similarity threshold 0.28
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedDocId}
              onChange={(e) => setSelectedDocId(e.target.value ? Number(e.target.value) : '')}
              className="px-2.5 py-1.5 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-200 max-w-[220px]"
            >
              <option value="">All My Indexed PDFs ({documents.filter((d) => d.scope === 'private').length})</option>
              {documents.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title} ({d.pageCount}p)
                </option>
              ))}
            </select>

            <select
              value={selectedSubjectId}
              onChange={(e) => setSelectedSubjectId(e.target.value ? Number(e.target.value) : '')}
              className="px-2.5 py-1.5 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-200"
            >
              <option value="">Any Subject</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code}
                </option>
              ))}
            </select>
          </div>
        </div>

        {error && (
          <div className="mx-5 mt-4 p-3 rounded-lg bg-red-950/50 border border-red-900/70 text-xs text-red-300">
            {error}
          </div>
        )}

        <div className="flex-1 p-5 overflow-y-auto space-y-5">
          {!activeConv || activeConv.messages.length === 0 ? (
            <div className="py-16 text-center max-w-lg mx-auto space-y-3">
              <Sparkles className="w-6 h-6 text-blue-400 mx-auto" />
              <h3 className="font-display text-base font-semibold text-slate-100">
                Ask Grounded Questions from Your PDFs
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Upload a PDF on the left, then ask about definitions, theorems, or exam topics. Answers include page citations and exact retrieved snippets, or warn you when context is insufficient.
              </p>
            </div>
          ) : (
            activeConv.messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[88%] rounded-xl p-4 ${
                    msg.role === 'user'
                      ? 'bg-blue-600 text-white text-sm'
                      : 'bg-[#0A0F1E] border border-slate-800 text-slate-200 w-full'
                  }`}
                >
                  {msg.role === 'assistant' && !msg.sufficientContext && (
                    <div className="mb-3 p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center gap-2 text-xs text-amber-300">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>
                        Insufficient document context matched your query in uploaded PDFs.
                      </span>
                    </div>
                  )}

                  {msg.role === 'user' ? (
                    <p className="leading-relaxed">{msg.content}</p>
                  ) : (
                    <SimpleMarkdown content={msg.content} />
                  )}

                  {msg.role === 'assistant' && msg.citationsJson && msg.citationsJson.length > 0 && (
                    <div className="mt-4 pt-3 border-t border-slate-800/80 space-y-2">
                      <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                        Retrieved Source Citations ({msg.citationsJson.length})
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {msg.citationsJson.map((cit, i) => (
                          <div
                            key={i}
                            className="p-2.5 rounded-lg bg-[#111827] border border-slate-800 text-[11px]"
                          >
                            <div className="flex items-center justify-between gap-2 text-blue-400 font-medium">
                              <span className="inline-flex items-center gap-1 truncate">
                                <FileText className="w-3 h-3 shrink-0" />
                                <span className="truncate">{cit.documentTitle}</span>
                              </span>
                              <span className="font-mono tabular-nums shrink-0">
                                p.{cit.pageNumber} · {Math.round(cit.similarity * 100)}%
                              </span>
                            </div>
                            <p className="mt-1 text-slate-400 line-clamp-2">{cit.snippet}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {followUps.length > 0 && (
          <div className="px-5 py-2 border-t border-slate-800/70 flex flex-wrap gap-2">
            {followUps.map((fq, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => void handleSend(fq)}
                className="text-left px-3 py-1.5 rounded-lg bg-[#0A0F1E] hover:bg-slate-800 border border-slate-800 text-xs text-blue-300 transition-colors"
              >
                {fq}
              </button>
            ))}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSend();
          }}
          className="p-4 border-t border-slate-800 flex items-center gap-3"
        >
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask a question grounded in your uploaded PDFs..."
            className="flex-1 px-4 py-2.5 rounded-lg bg-[#0A0F1E] border border-slate-800 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
          />
          <button
            type="submit"
            disabled={sending || !question.trim()}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium transition-colors disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{sending ? 'Retrieving...' : 'Ask'}</span>
          </button>
        </form>
      </div>
    </div>
  );
}
