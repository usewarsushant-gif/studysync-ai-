import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { AuthScreen } from './components/AuthScreen';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Layout } from './components/Layout';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AdaptiveEnginePage } from './pages/AdaptiveEnginePage';
import { AchievementsPage } from './pages/AchievementsPage';
import { AdminPage } from './pages/AdminPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { AttendancePage } from './pages/AttendancePage';
import { AutomationPage } from './pages/AutomationPage';
import { CareerAssistantPage } from './pages/CareerAssistantPage';
import { CodingAssistantPage } from './pages/CodingAssistantPage';
import { DashboardPage } from './pages/DashboardPage';
import { ExamPrepPage } from './pages/ExamPrepPage';
import { FacultyPage } from './pages/FacultyPage';
import { PdfIntelligencePage } from './pages/PdfIntelligencePage';
import { ProfilePage } from './pages/ProfilePage';
import { QuizEnginePage } from './pages/QuizEnginePage';
import { RagAssistantPage } from './pages/RagAssistantPage';
import { StudyPlannerPage } from './pages/StudyPlannerPage';
import { TasksPage } from './pages/TasksPage';
import { VoiceAssistantPage } from './pages/VoiceAssistantPage';

function WorkspaceRoutes() {
  const { firebaseUser, authReady, dbUser, contextLoading } = useAuth();

  if (!authReady || (firebaseUser && !dbUser && contextLoading)) {
    return (
      <div className="min-h-screen bg-[#0A0F1E] flex items-center justify-center text-slate-300">
        <div className="flex items-center gap-3 text-sm">
          <Loader2 className="w-5 h-5 animate-spin text-blue-400" />
          <span>Initializing StudySync AI workspace...</span>
        </div>
      </div>
    );
  }

  if (!firebaseUser) {
    return <AuthScreen />;
  }

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/rag" element={<RagAssistantPage />} />
        <Route path="/pdf-intelligence" element={<PdfIntelligencePage />} />
        <Route path="/coding" element={<CodingAssistantPage />} />
        <Route path="/voice" element={<VoiceAssistantPage />} />
        <Route path="/adaptive" element={<AdaptiveEnginePage />} />
        <Route path="/quizzes" element={<QuizEnginePage />} />
        <Route path="/exam-prep" element={<ExamPrepPage />} />
        <Route path="/planner" element={<StudyPlannerPage />} />
        <Route path="/attendance" element={<AttendancePage />} />
        <Route path="/tasks" element={<TasksPage />} />
        <Route path="/career" element={<CareerAssistantPage />} />
        <Route path="/achievements" element={<AchievementsPage />} />
        <Route path="/automation" element={<AutomationPage />} />
        <Route path="/analytics" element={<AnalyticsPage />} />
        <Route path="/faculty" element={<FacultyPage />} />
        <Route path="/admin" element={<AdminPage />} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <BrowserRouter>
          <WorkspaceRoutes />
        </BrowserRouter>
      </AuthProvider>
    </ErrorBoundary>
  );
}
