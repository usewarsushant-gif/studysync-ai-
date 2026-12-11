import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Briefcase,
  CheckCircle2,
  Compass,
  FileText,
  HelpCircle,
  Loader2,
  Sparkles,
  Upload,
} from 'lucide-react';
import { apiClient } from '../services/apiClient';
import type { CareerProfileItem, ResumeAnalysisItem } from '../types';

export function CareerAssistantPage() {
  const [profile, setProfile] = useState<CareerProfileItem | null>(null);
  const [resumes, setResumes] = useState<ResumeAnalysisItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [buildingRoadmap, setBuildingRoadmap] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [targetRole, setTargetRole] = useState('Full-Stack Software Engineer');
  const [interestsText, setInterestsText] = useState(
    'Full-Stack Web Development, Backend APIs, Cloud Engineering'
  );
  const [skillsText, setSkillsText] = useState('C++, Python, SQL, React, TypeScript');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.getCareerOverview();
      setProfile(res.profile);
      setResumes(res.resumes);
      if (res.profile) {
        setTargetRole(res.profile.targetRole);
        if (res.profile.careerInterestsJson.length > 0) {
          setInterestsText(res.profile.careerInterestsJson.join(', '));
        }
        if (res.profile.currentSkillsJson.length > 0) {
          setSkillsText(res.profile.currentSkillsJson.join(', '));
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load career assistant.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleUploadResume = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) return;
    setUploading(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append('file', selectedFile);
      fd.append('targetRole', targetRole);
      const res = await apiClient.uploadResume(fd);
      setResumes((prev) => [res.resume, ...prev]);
      setSelectedFile(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Resume upload and analysis failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleGenerateRoadmap = async (e: React.FormEvent) => {
    e.preventDefault();
    setBuildingRoadmap(true);
    setError(null);
    try {
      const interests = interestsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const skills = skillsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await apiClient.generateCareerRoadmap({
        targetRole: targetRole.trim(),
        careerInterests: interests.length > 0 ? interests : [targetRole.trim()],
        currentSkills: skills,
      });
      setProfile(res.profile);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate career roadmap.');
    } finally {
      setBuildingRoadmap(false);
    }
  };

  const latestResume = resumes[0] ?? null;

  if (loading && !profile) {
    return (
      <div className="flex items-center justify-center py-20 text-slate-400 gap-2 text-sm">
        <Loader2 className="w-4 h-4 animate-spin text-blue-400" />
        <span>Loading AI Career &amp; Resume Assistant...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl font-semibold text-slate-100">
          AI Career &amp; Resume Assistant
        </h2>
        <p className="text-xs text-slate-400 mt-1">
          Upload your `.pdf` or `.txt` resume for structured skill extraction, gap analysis, career roadmaps, and technical &amp; HR interview preparation.
        </p>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-950/30 border border-rose-800/70 text-xs text-rose-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Top Row: Resume Upload + Career Roadmap Config */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form
          onSubmit={handleUploadResume}
          className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center gap-2">
            <Upload className="w-4 h-4 text-blue-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              1. Upload &amp; Analyze Resume (.pdf or .txt)
            </h3>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">Target Role for Skill Gap Check</label>
            <input
              type="text"
              required
              value={targetRole}
              onChange={(e) => setTargetRole(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100 focus:outline-none focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">Resume File (max 5 MB)</label>
            <input
              type="file"
              accept=".pdf,.txt,application/pdf,text/plain"
              onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
              className="block w-full text-xs text-slate-300 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border file:border-slate-700 file:bg-[#0A0F1E] file:text-xs file:font-medium file:text-slate-200 hover:file:bg-slate-800"
            />
          </div>

          <button
            type="submit"
            disabled={!selectedFile || uploading}
            className="w-full py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-xs font-medium text-white inline-flex items-center justify-center gap-2"
          >
            {uploading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <FileText className="w-4 h-4" />
            )}
            <span>{uploading ? 'Extracting & Scoring Resume...' : 'Analyze Resume'}</span>
          </button>
        </form>

        <form
          onSubmit={handleGenerateRoadmap}
          className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center gap-2">
            <Compass className="w-4 h-4 text-violet-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              2. Career Roadmap &amp; Interview Generator
            </h3>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">Career Interests (comma-separated)</label>
            <input
              type="text"
              required
              value={interestsText}
              onChange={(e) => setInterestsText(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">Current Technical Skills</label>
            <input
              type="text"
              value={skillsText}
              onChange={(e) => setSkillsText(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100"
            />
          </div>

          <button
            type="submit"
            disabled={buildingRoadmap}
            className="w-full py-2.5 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-xs font-medium text-white inline-flex items-center justify-center gap-2"
          >
            {buildingRoadmap ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
            <span>
              {buildingRoadmap
                ? 'Generating Roadmap & Interview Prep...'
                : 'Generate Career Roadmap & Interview Q&A'}
            </span>
          </button>
        </form>
      </div>

      {/* Latest Resume Analysis */}
      {latestResume && (
        <section className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                Resume Intelligence · {latestResume.fileName}
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Target Role: {latestResume.targetRole}
                {latestResume.parsedProfileJson.headline
                  ? ` · ${latestResume.parsedProfileJson.headline}`
                  : ''}
              </p>
            </div>
            <div className="text-right">
              <p className="text-[11px] text-slate-400">Role Skill Match</p>
              <p className="font-mono text-2xl font-bold text-blue-400 tabular-nums">
                {latestResume.matchScore}%
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="space-y-2">
              <h4 className="font-semibold text-emerald-300">Extracted Skills</h4>
              <p className="text-slate-300 leading-relaxed">
                {latestResume.parsedProfileJson.skills.join(' · ') || 'None extracted'}
              </p>
            </div>
            <div className="space-y-2">
              <h4 className="font-semibold text-amber-300">Missing Technical Skills</h4>
              <p className="text-slate-300 leading-relaxed">
                {latestResume.missingSkillsJson.join(' · ') || 'No major gaps flagged'}
              </p>
            </div>
            <div className="space-y-2">
              <h4 className="font-semibold text-slate-200">Education &amp; Projects</h4>
              <ul className="space-y-1 text-slate-400 list-disc pl-4">
                {latestResume.parsedProfileJson.projects.slice(0, 3).map((p, i) => (
                  <li key={i}>{p}</li>
                ))}
                {latestResume.parsedProfileJson.education.slice(0, 2).map((ed, i) => (
                  <li key={`ed-${i}`}>{ed}</li>
                ))}
              </ul>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-800/80">
            <h4 className="text-xs font-semibold text-blue-400 mb-2">
              Personalized Improvement Recommendations
            </h4>
            <ul className="space-y-1.5 text-xs text-slate-300">
              {latestResume.recommendationsJson.map((rec, i) => (
                <li key={i} className="flex items-start gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 mt-0.5 shrink-0" />
                  <span>{rec}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {/* Career Learning Roadmap */}
      {profile && profile.roadmapJson.length > 0 && (
        <section className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Briefcase className="w-4 h-4 text-blue-400" />
              <span>Career Learning Roadmap — {profile.targetRole}</span>
            </h3>
            {profile.missingSkillsJson.length > 0 && (
              <span className="text-[11px] text-amber-300">
                Focus Gaps: {profile.missingSkillsJson.slice(0, 4).join(' · ')}
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {profile.roadmapJson.map((phase, idx) => (
              <div
                key={idx}
                className="p-4 rounded-lg bg-[#0A0F1E] border border-slate-800 space-y-2"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono text-blue-400 font-semibold">{phase.phase}</span>
                  <span className="text-slate-400 tabular-nums">{phase.duration}</span>
                </div>
                <h4 className="text-sm font-semibold text-slate-100">{phase.title}</h4>
                <ul className="space-y-1 text-xs text-slate-300 list-disc pl-4">
                  {phase.tasks.map((t, i) => (
                    <li key={i}>{t}</li>
                  ))}
                </ul>
                {phase.resources.length > 0 && (
                  <p className="text-[11px] text-slate-400 pt-1">
                    Resources: {phase.resources.join(' · ')}
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Interview Prep & Internship Tips */}
      {profile &&
        (profile.interviewPrepJson.technicalQuestions.length > 0 ||
          profile.interviewPrepJson.hrQuestions.length > 0) && (
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                <HelpCircle className="w-4 h-4 text-blue-400" />
                <span>Technical Interview Questions</span>
              </h3>
              <div className="divide-y divide-slate-800/80">
                {profile.interviewPrepJson.technicalQuestions.map((q, i) => (
                  <div key={i} className="py-3 first:pt-0 last:pb-0 space-y-1">
                    <p className="text-[11px] font-mono text-violet-400">{q.topic}</p>
                    <p className="text-xs font-medium text-slate-100">{q.question}</p>
                    <p className="text-xs text-slate-400 leading-relaxed">{q.guidance}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-100 mb-3">
                  HR Interview Preparation
                </h3>
                <div className="divide-y divide-slate-800/80">
                  {profile.interviewPrepJson.hrQuestions.map((q, i) => (
                    <div key={i} className="py-3 first:pt-0 last:pb-0 space-y-1">
                      <p className="text-xs font-medium text-slate-100">{q.question}</p>
                      <p className="text-xs text-slate-400 leading-relaxed">{q.guidance}</p>
                    </div>
                  ))}
                </div>
              </div>

              {profile.interviewPrepJson.internshipTips.length > 0 && (
                <div className="pt-3 border-t border-slate-800">
                  <h4 className="text-xs font-semibold text-emerald-300 mb-2">
                    Internship Preparation Guidance
                  </h4>
                  <ul className="space-y-1 text-xs text-slate-300 list-disc pl-4">
                    {profile.interviewPrepJson.internshipTips.map((tip, i) => (
                      <li key={i}>{tip}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </section>
        )}
    </div>
  );
}
