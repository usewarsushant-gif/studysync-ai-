import React, { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  FileText,
  Search,
  Sparkles,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { SimpleMarkdown } from '../components/SimpleMarkdown';
import { useAuth } from '../context/AuthContext';
import { apiClient } from '../services/apiClient';
import type { DocumentItem, SummaryIntelligenceItem } from '../types';

export function PdfIntelligencePage() {
  const { subjects } = useAuth();
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [summaries, setSummaries] = useState<SummaryIntelligenceItem[]>([]);
  const [selectedDocId, setSelectedDocId] = useState<number | null>(null);
  const [activeSummary, setActiveSummary] = useState<SummaryIntelligenceItem | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchMatches, setSearchMatches] = useState<
    Array<{ chunkId: number; pageNumber: number; content: string }>
  >([]);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadSubjectId, setUploadSubjectId] = useState<number | ''>('');
  const [uploading, setUploading] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [searching, setSearching] = useState(false);
  const [activeTab, setActiveTab] = useState<'chapters' | 'definitions' | 'revision' | 'qa'>('chapters');
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [docsRes, sumRes] = await Promise.all([
        apiClient.listDocuments(),
        apiClient.listSummaries(),
      ]);
      const docs = docsRes?.documents ?? [];
      const sums = sumRes?.summaries ?? [];
      setDocuments(docs);
      setSummaries(sums);
      if (docs.length > 0) {
        setSelectedDocId((prev) => prev ?? docs[0].id);
      }
      if (sums.length > 0) {
        setActiveSummary((prev) => prev ?? sums[0]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load PDF intelligence.');
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);

    const formData = new FormData();
    formData.append('file', file);
    formData.append('title', uploadTitle.trim() || file.name.replace(/\.pdf$/i, ''));
    if (uploadSubjectId) formData.append('subjectId', String(uploadSubjectId));

    try {
      const res = await apiClient.uploadDocument(formData);
      if (!res?.document) {
        throw new Error('Failed to upload PDF document. Please retry.');
      }
      setUploadTitle('');
      const docsRes = await apiClient.listDocuments();
      setDocuments(docsRes?.documents ?? []);
      setSelectedDocId(res.document.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleGenerateIntelligence = async (docId: number) => {
    setAnalyzing(true);
    setError(null);
    try {
      const res = await apiClient.generateSummary(docId);
      const created = res?.summary;
      if (!created) {
        throw new Error('AI did not return a study summary. Please retry.');
      }
      setSummaries((prev) => [created, ...prev]);
      setActiveSummary(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to analyze PDF.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDocId || !searchQuery.trim()) return;
    setSearching(true);
    setError(null);
    try {
      const res = await apiClient.searchDocument(selectedDocId, searchQuery.trim());
      setSearchMatches(res.matches);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Search failed.');
    } finally {
      setSearching(false);
    }
  };

  const handleDeleteDoc = async (docId: number) => {
    await apiClient.deleteDocument(docId);
    setDocuments((prev) => prev.filter((d) => d.id !== docId));
    setSummaries((prev) => prev.filter((s) => s.documentId !== docId));
    if (selectedDocId === docId) setSelectedDocId(null);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left Column: Upload & Document Library */}
      <div className="lg:col-span-4 space-y-5">
        <section className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2">
            <UploadCloud className="w-4 h-4 text-blue-400" />
            <h2 className="font-display text-sm font-semibold text-slate-100">
              Upload Academic PDF
            </h2>
          </div>
          <input
            type="text"
            value={uploadTitle}
            onChange={(e) => setUploadTitle(e.target.value)}
            placeholder="Document title (optional)"
            className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100"
          />
          <select
            value={uploadSubjectId}
            onChange={(e) => setUploadSubjectId(e.target.value ? Number(e.target.value) : '')}
            className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100"
          >
            <option value="">Select Subject (Optional)</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.code} · {s.name}
              </option>
            ))}
          </select>
          <label className="block text-center px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white cursor-pointer">
            {uploading ? 'Processing PDF...' : 'Upload PDF (max 10MB)'}
            <input
              type="file"
              accept="application/pdf,.pdf"
              disabled={uploading}
              onChange={(e) => void handleUpload(e)}
              className="hidden"
            />
          </label>
        </section>

        <section className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3">
          <h3 className="font-display text-sm font-semibold text-slate-100">
            Indexed Documents ({documents.length})
          </h3>
          {documents.length === 0 ? (
            <p className="text-xs text-slate-500">No PDFs uploaded yet.</p>
          ) : (
            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {documents.map((doc) => (
                <div
                  key={doc.id}
                  onClick={() => {
                    setSelectedDocId(doc.id);
                    setSearchMatches([]);
                  }}
                  className={`p-3 rounded-lg border cursor-pointer transition-colors ${
                    selectedDocId === doc.id
                      ? 'bg-blue-600/15 border-blue-500/40'
                      : 'bg-[#0A0F1E] border-slate-800/80 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-100 truncate">{doc.title}</p>
                      <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                        {doc.pageCount} pages ·{' '}
                        {doc.scope === 'course_resource' ? 'Faculty Note' : 'Personal PDF'}
                      </p>
                    </div>
                    {doc.scope === 'private' && (
                      <button
                        type="button"
                        aria-label="Delete document"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDeleteDoc(doc.id);
                        }}
                        className="text-slate-500 hover:text-rose-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {selectedDocId && (
            <button
              type="button"
              disabled={analyzing}
              onClick={() => void handleGenerateIntelligence(selectedDocId)}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-medium text-white transition-colors disabled:opacity-60"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>
                {analyzing ? 'Extracting Study Intelligence...' : 'Generate AI Study Pack'}
              </span>
            </button>
          )}
        </section>

        <section className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3">
          <h3 className="font-display text-sm font-semibold text-slate-100">
            Saved Intelligence Packs
          </h3>
          {summaries.length === 0 ? (
            <p className="text-xs text-slate-500">
              Select a document above and click &ldquo;Generate AI Study Pack&rdquo;.
            </p>
          ) : (
            <div className="space-y-1.5 max-h-56 overflow-y-auto">
              {summaries.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setActiveSummary(s)}
                  className={`w-full text-left px-3 py-2 rounded-lg text-xs transition-colors ${
                    activeSummary?.id === s.id
                      ? 'bg-blue-600/15 text-blue-300 border border-blue-500/30'
                      : 'text-slate-300 hover:bg-slate-800/60 border border-transparent'
                  }`}
                >
                  <p className="font-medium truncate">{s.documentTitle}</p>
                  <p className="text-[11px] text-slate-500">
                    {s.chapterSummariesJson.length} chapters · {s.qaSetJson.length} Q&amp;A pairs
                  </p>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Right Column: Search & Structured Study Intelligence */}
      <div className="lg:col-span-8 space-y-5">
        {error && (
          <div className="p-3 rounded-lg bg-red-950/50 border border-red-900/70 text-xs text-red-300">
            {error}
          </div>
        )}

        {/* In-Document Search */}
        <section className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3">
          <form onSubmit={handleSearch} className="flex items-center gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  selectedDocId
                    ? 'Search keywords inside selected PDF...'
                    : 'Select a PDF on the left to search inside it'
                }
                className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
              />
            </div>
            <button
              type="submit"
              disabled={!selectedDocId || searching || !searchQuery.trim()}
              className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-100 disabled:opacity-50"
            >
              {searching ? 'Searching...' : 'Search PDF'}
            </button>
          </form>

          {searchMatches.length > 0 && (
            <div className="space-y-2 pt-2 max-h-52 overflow-y-auto">
              {searchMatches.map((m) => (
                <div key={m.chunkId} className="p-3 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs">
                  <span className="font-mono text-blue-400">Page {m.pageNumber}</span>
                  <p className="mt-1 text-slate-300 leading-relaxed">{m.content}</p>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Extracted Intelligence Tabs */}
        <section className="bg-[#111827] border border-slate-800/90 rounded-xl p-6 min-h-[460px]">
          {!activeSummary ? (
            <div className="py-20 text-center space-y-3">
              <BookOpen className="w-6 h-6 text-slate-500 mx-auto" />
              <p className="text-sm font-medium text-slate-300">
                No PDF Study Intelligence Selected
              </p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Upload a lecture PDF and click &ldquo;Generate AI Study Pack&rdquo; to extract chapter summaries, key definitions, exam revision notes, and Q&amp;A sets.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-800">
                <div>
                  <div className="flex items-center gap-2 text-blue-400 text-xs font-medium">
                    <FileText className="w-3.5 h-3.5" />
                    <span>{activeSummary.fileName}</span>
                  </div>
                  <h2 className="mt-1 font-display text-lg font-semibold text-slate-100">
                    {activeSummary.documentTitle}
                  </h2>
                </div>

                <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0A0F1E] border border-slate-800">
                  {(
                    [
                      ['chapters', 'Chapters & Topics'],
                      ['definitions', 'Key Definitions'],
                      ['revision', 'Revision Notes'],
                      ['qa', 'Exam Q&A'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setActiveTab(key)}
                      className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                        activeTab === key
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {activeTab === 'chapters' && (
                <div className="space-y-5">
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2.5">
                      Important Topics &amp; Core Concepts
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {[...activeSummary.importantTopicsJson, ...activeSummary.importantConceptsJson].map(
                        (topic, idx) => (
                          <div
                            key={idx}
                            className="px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-200"
                          >
                            {topic}
                          </div>
                        )
                      )}
                    </div>
                  </div>

                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2.5">
                      Chapter-Wise Summaries
                    </h3>
                    <div className="space-y-3">
                      {activeSummary.chapterSummariesJson.map((ch, idx) => (
                        <div key={idx} className="p-4 rounded-lg bg-[#0A0F1E] border border-slate-800">
                          <h4 className="font-display text-sm font-semibold text-blue-300">
                            {ch.chapter}
                          </h4>
                          <p className="mt-1.5 text-xs text-slate-300 leading-relaxed">
                            {ch.summary}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'definitions' && (
                <div className="divide-y divide-slate-800">
                  {activeSummary.keyDefinitionsJson.map((def, idx) => (
                    <div key={idx} className="py-3 first:pt-0 last:pb-0">
                      <p className="text-sm font-semibold text-blue-300">{def.term}</p>
                      <p className="mt-1 text-xs text-slate-300 leading-relaxed">
                        {def.definition}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {activeTab === 'revision' && (
                <div className="p-4 rounded-lg bg-[#0A0F1E] border border-slate-800">
                  <SimpleMarkdown content={activeSummary.revisionNotes} />
                </div>
              )}

              {activeTab === 'qa' && (
                <div className="space-y-3">
                  {activeSummary.qaSetJson.map((qa, idx) => (
                    <div key={idx} className="p-4 rounded-lg bg-[#0A0F1E] border border-slate-800">
                      <p className="text-xs font-semibold text-slate-100">
                        Q{idx + 1}. {qa.question}
                      </p>
                      <p className="mt-2 text-xs text-slate-300 leading-relaxed">{qa.answer}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
