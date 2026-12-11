import React, { useState } from 'react';
import {
  BookOpenCheck,
  BrainCircuit,
  FileSearch,
  GraduationCap,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
  User,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function AuthScreen() {
  const { signInWithGoogle, signInWithEmail, registerWithEmail, authError, clearAuthError } =
    useAuth();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [branch, setBranch] = useState('B.Tech CSE (Data Science)');
  const [semester, setSemester] = useState('Semester 6');
  const [submitting, setSubmitting] = useState(false);

  const handleGoogle = async () => {
    setSubmitting(true);
    try {
      await signInWithGoogle();
    } catch {
      // handled in context
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await signInWithEmail(email, password);
      } else {
        await registerWithEmail({ displayName, email, password, branch, semester });
      }
    } catch {
      // handled in context
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0A0F1E] text-slate-100 flex flex-col lg:flex-row">
      {/* Left Narrative Column */}
      <div className="lg:w-1/2 bg-[#0D152B] border-b lg:border-b-0 lg:border-r border-slate-800/80 p-8 lg:p-14 flex flex-col justify-between">
        <div>
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-blue-600/15 border border-blue-500/30 flex items-center justify-center text-blue-400">
              <GraduationCap className="w-5 h-5" />
            </div>
            <div>
              <span className="font-display text-lg font-semibold tracking-tight text-slate-100">
                StudySync AI
              </span>
              <p className="text-[11px] text-slate-400">
                Adaptive Learning &amp; Academic Automation
              </p>
            </div>
          </div>

          <div className="mt-12 max-w-xl">
            <p className="text-xs font-medium text-blue-400 tracking-wide uppercase">
              B.Tech CSE (Data Science) · Full-Stack Platform
            </p>
            <h1 className="mt-3 font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-50 leading-tight [text-wrap:balance]">
              Adaptive Learning Intelligence &amp; Academic Workflow Automation
            </h1>
            <p className="mt-4 text-sm sm:text-base text-slate-400 leading-relaxed">
              Query your lecture PDFs with semantic RAG citations, analyze weak subjects through an explainable priority scoring model, generate adaptive study timetables, and manage coursework across Student, Faculty, and Admin roles.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-xl">
            <div className="p-4 rounded-xl bg-[#111827] border border-slate-800/90">
              <div className="flex items-center gap-2.5 text-sm font-semibold text-slate-100">
                <FileSearch className="w-4 h-4 text-blue-400 shrink-0" />
                <span>Semantic RAG Assistant</span>
              </div>
              <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">
                Vector embeddings with cosine retrieval and page-level PDF source citations.
              </p>
            </div>
            <div className="p-4 rounded-xl bg-[#111827] border border-slate-800/90">
              <div className="flex items-center gap-2.5 text-sm font-semibold text-slate-100">
                <BrainCircuit className="w-4 h-4 text-violet-400 shrink-0" />
                <span>Adaptive Learning Engine</span>
              </div>
              <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">
                Weighted scoring across quiz accuracy, difficulty, pending load, and exam urgency.
              </p>
            </div>
            <div className="p-4 rounded-xl bg-[#111827] border border-slate-800/90">
              <div className="flex items-center gap-2.5 text-sm font-semibold text-slate-100">
                <Sparkles className="w-4 h-4 text-blue-400 shrink-0" />
                <span>PDF Intelligence &amp; Quizzes</span>
              </div>
              <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">
                Chapter summaries, key definitions, Q&amp;A extraction, and timed MCQ exams.
              </p>
            </div>
            <div className="p-4 rounded-xl bg-[#111827] border border-slate-800/90">
              <div className="flex items-center gap-2.5 text-sm font-semibold text-slate-100">
                <ShieldCheck className="w-4 h-4 text-violet-400 shrink-0" />
                <span>PostgreSQL + RBAC</span>
              </div>
              <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">
                20-table relational Cloud SQL schema with Student, Faculty, and Admin portals.
              </p>
            </div>
          </div>
        </div>

        <p className="mt-10 text-xs text-slate-500">
          StudySync AI · Cloud SQL PostgreSQL, Gemini Embeddings RAG &amp; Firebase Auth
        </p>
      </div>

      {/* Right Authentication Panel */}
      <div className="lg:w-1/2 flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md bg-[#111827] border border-slate-800 rounded-xl p-7 sm:p-8">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-xl font-semibold text-slate-100">
                {mode === 'login' ? 'Sign In to StudySync AI' : 'Create Academic Account'}
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                {mode === 'login'
                  ? 'Access your synced subjects, RAG knowledge base, and analytics'
                  : 'Register for role-based academic workspace access'}
              </p>
            </div>
            <BookOpenCheck className="w-5 h-5 text-blue-400 shrink-0" />
          </div>

          <div className="mt-6 flex p-1 rounded-lg bg-[#0A0F1E] border border-slate-800">
            <button
              type="button"
              onClick={() => {
                clearAuthError();
                setMode('login');
              }}
              className={`flex-1 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'login'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                clearAuthError();
                setMode('register');
              }}
              className={`flex-1 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'register'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Register
            </button>
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={handleGoogle}
            className="mt-5 w-full flex items-center justify-center gap-2.5 px-4 py-2.5 rounded-lg bg-slate-100 hover:bg-white text-slate-900 text-sm font-semibold transition-colors disabled:opacity-60"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
              />
            </svg>
            Continue with Google
          </button>

          <div className="my-5 flex items-center gap-3">
            <div className="h-px flex-1 bg-slate-800" />
            <span className="text-xs text-slate-500">or with email</span>
            <div className="h-px flex-1 bg-slate-800" />
          </div>

          {authError && (
            <div className="mb-4 p-3 rounded-lg bg-red-950/50 border border-red-900/70 text-xs text-red-300 leading-relaxed">
              {authError}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5">
            {mode === 'register' && (
              <>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Full Name
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      maxLength={100}
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Sushant Deshmukh"
                      className="w-full pl-9 pr-3 py-2.5 rounded-lg bg-[#0A0F1E] border border-slate-800 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      Department
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={100}
                      value={branch}
                      onChange={(e) => setBranch(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      Semester
                    </label>
                    <select
                      value={semester}
                      onChange={(e) => setSemester(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100 focus:outline-none focus:border-blue-500"
                    >
                      <option>Semester 5</option>
                      <option>Semester 6</option>
                      <option>Semester 7</option>
                      <option>Semester 8</option>
                    </select>
                  </div>
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                University Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="student@university.edu"
                  className="w-full pl-9 pr-3 py-2.5 rounded-lg bg-[#0A0F1E] border border-slate-800 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-9 pr-3 py-2.5 rounded-lg bg-[#0A0F1E] border border-slate-800 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium transition-colors disabled:opacity-60"
            >
              {submitting
                ? 'Authenticating...'
                : mode === 'login'
                ? 'Sign In to Workspace'
                : 'Create Account'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
