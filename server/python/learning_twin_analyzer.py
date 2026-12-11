#!/usr/bin/env python3
"""
StudySync AI - Learning Twin Intelligent Analysis Engine

Reads student learning telemetry JSON from stdin and outputs structured mastery,
classification, linear trend regression, consistency, and explainable reasoning
as JSON on stdout.

Honesty & Guardrails:
- Uses scikit-learn LinearRegression ONLY when scikit-learn is installed AND a
  topic has >= 4 historical attempts; otherwise falls back cleanly to pure-Python
  ordinary least squares without claiming ML regression was trained.
- Enforces minimum evidence guard: never marks a topic as 'Needs Improvement'
  from a single quiz attempt alone.
"""

from __future__ import annotations

import json
import math
import sys
from typing import Any, Dict, List, Tuple

try:
    import numpy as np  # type: ignore
    import pandas as pd  # type: ignore
    from sklearn.linear_model import LinearRegression  # type: ignore

    SKLEARN_AVAILABLE = True
except ImportError:
    np = None
    pd = None
    LinearRegression = None
    SKLEARN_AVAILABLE = False

DEFAULT_WEIGHTS: Dict[str, float] = {
    "quizAccuracy": 0.50,
    "recentPerformance": 0.25,
    "revisionPerformance": 0.15,
    "topicCompletion": 0.10,
}


def clamp(value: float, low: float = 0.0, high: float = 100.0) -> float:
    return max(low, min(high, value))


def normalize_weights(raw_weights: Any) -> Dict[str, float]:
    if not isinstance(raw_weights, dict):
        return dict(DEFAULT_WEIGHTS)

    keys = ("quizAccuracy", "recentPerformance", "revisionPerformance", "topicCompletion")
    parsed: Dict[str, float] = {}
    for k in keys:
        val = raw_weights.get(k, DEFAULT_WEIGHTS[k])
        try:
            num = float(val)
        except (TypeError, ValueError):
            num = DEFAULT_WEIGHTS[k]
        if num < 0 or math.isnan(num) or math.isinf(num):
            num = DEFAULT_WEIGHTS[k]
        parsed[k] = num

    total = sum(parsed.values())
    if total <= 0:
        return dict(DEFAULT_WEIGHTS)

    return {k: parsed[k] / total for k in keys}


def compute_trend(scores: List[float]) -> Tuple[str, float, bool]:
    """
    Computes linear trend slope over chronological attempt scores.
    Uses sklearn.linear_model.LinearRegression ONLY when sklearn is installed
    and len(scores) >= 4.
    """
    n = len(scores)
    if n < 2:
        return "insufficient_data", 0.0, False

    used_sklearn = False
    slope = 0.0

    if SKLEARN_AVAILABLE and n >= 4 and np is not None and LinearRegression is not None:
        x = np.arange(n, dtype=float).reshape(-1, 1)
        y = np.array(scores, dtype=float)
        model = LinearRegression()
        model.fit(x, y)
        slope = float(model.coef_[0])
        used_sklearn = True
    else:
        xs = [float(i) for i in range(n)]
        mean_x = sum(xs) / n
        mean_y = sum(scores) / n
        num = sum((xs[i] - mean_x) * (scores[i] - mean_y) for i in range(n))
        den = sum((xs[i] - mean_x) ** 2 for i in range(n))
        slope = (num / den) if den > 0 else 0.0

    rounded_slope = round(slope, 2)
    if rounded_slope >= 3.0:
        trend = "improving"
    elif rounded_slope <= -3.0:
        trend = "declining"
    else:
        trend = "stable"

    return trend, rounded_slope, used_sklearn


def analyze_topic(
    topic: Dict[str, Any],
    weights: Dict[str, float],
    weak_threshold: float,
) -> Dict[str, Any]:
    subject_id = topic.get("subjectId")
    subject_name = str(topic.get("subjectName") or "General")
    topic_name = str(topic.get("topicName") or "General Topic")
    attempts = topic.get("attempts") or []
    revision_scores = topic.get("revisionScores") or []
    topic_completion_pct = clamp(float(topic.get("topicCompletionPct") or 0.0))
    repeated_mistake_count = max(0, int(topic.get("repeatedMistakeCount") or 0))
    last_practiced_at = topic.get("lastPracticedAt")

    attempts_count = len(attempts)
    total_questions_answered = sum(max(0, int(a.get("totalQuestions") or 0)) for a in attempts)
    correct_answers = sum(max(0, int(a.get("correctAnswers") or 0)) for a in attempts)

    attempt_percentages = [clamp(float(a.get("percentage") or 0.0)) for a in attempts]
    rev_percentages = [clamp(float(r.get("score") or 0.0)) for r in revision_scores]

    if attempts_count > 0:
        quiz_accuracy = round(sum(attempt_percentages) / attempts_count, 1)
        recent_slice = attempt_percentages[-2:] if attempts_count >= 2 else attempt_percentages
        recent_performance = round(sum(recent_slice) / len(recent_slice), 1)
    else:
        quiz_accuracy = 0.0
        recent_performance = round(topic_completion_pct, 1) if topic_completion_pct > 0 else 0.0

    has_revision_data = len(rev_percentages) > 0
    if has_revision_data:
        revision_performance = round(sum(rev_percentages) / len(rev_percentages), 1)
    elif attempts_count > 0:
        # Neutral baseline before first revision session so strong quiz takers aren't penalized
        revision_performance = quiz_accuracy
    else:
        revision_performance = round(topic_completion_pct, 1) if topic_completion_pct > 0 else 0.0

    mastery_score = round(
        clamp(
            weights["quizAccuracy"] * quiz_accuracy
            + weights["recentPerformance"] * recent_performance
            + weights["revisionPerformance"] * revision_performance
            + weights["topicCompletion"] * topic_completion_pct
        ),
        1,
    )

    improvement_trend, trend_slope, sklearn_used_topic = compute_trend(attempt_percentages)

    # Classification with explicit minimum-evidence guard
    if attempts_count == 0 and topic_completion_pct <= 0 and not has_revision_data:
        classification = "Not Started"
        classification_reason = (
            "No quiz attempts, revision sessions, or syllabus progress recorded yet for this topic."
        )
        revision_priority = 15.0
        practice_requirement = "standard"
    elif attempts_count == 0:
        classification = "Good" if mastery_score >= 75.0 else "Developing"
        classification_reason = (
            f"Syllabus/study completion is {round(topic_completion_pct, 1)}% with 0 quiz attempts yet; "
            "complete at least 2 quizzes to verify topic mastery."
        )
        revision_priority = round(clamp(65.0 - mastery_score * 0.4, 15.0, 70.0), 1)
        practice_requirement = "medium"
    elif attempts_count == 1:
        # Minimum-evidence guard: never classify as Needs Improvement from 1 quiz alone
        if mastery_score >= 80.0 and quiz_accuracy >= 80.0:
            classification = "Good"
            classification_reason = (
                f"Single quiz attempt scored {quiz_accuracy}%. Classified as 'Good' while awaiting "
                "a second attempt to confirm sustained 'Strong' mastery."
            )
            revision_priority = 25.0
            practice_requirement = "low"
        else:
            classification = "Developing"
            classification_reason = (
                f"Only 1 quiz attempt recorded ({quiz_accuracy}% accuracy). Minimum-evidence guard "
                "keeps this topic in 'Developing' until a follow-up attempt or repeated mistakes confirm a gap."
            )
            revision_priority = round(
                clamp(45.0 + max(0.0, weak_threshold - quiz_accuracy) * 0.6, 25.0, 75.0), 1
            )
            practice_requirement = "medium"
    else:
        has_repeated_mistakes = repeated_mistake_count >= 2
        if mastery_score < weak_threshold or (
            quiz_accuracy < weak_threshold and has_repeated_mistakes
        ):
            classification = "Needs Improvement"
            practice_requirement = "high"
            reasons = [
                f"Mastery is {mastery_score}% across {attempts_count} attempts (threshold {weak_threshold}%)"
            ]
            if has_repeated_mistakes:
                reasons.append(f"{repeated_mistake_count} repeated mistakes recorded")
            if improvement_trend == "declining":
                reasons.append(f"recent score trend is declining (slope {trend_slope})")
            classification_reason = "; ".join(reasons) + "."
        elif mastery_score >= 85.0 and repeated_mistake_count == 0 and improvement_trend != "declining":
            classification = "Strong"
            practice_requirement = "low"
            classification_reason = (
                f"Consistent high mastery ({mastery_score}%) across {attempts_count} attempts with "
                f"0 repeated mistakes and {improvement_trend.replace('_', ' ')} trend."
            )
        elif mastery_score >= 70.0:
            classification = "Good"
            practice_requirement = "medium" if has_repeated_mistakes else "standard"
            classification_reason = (
                f"Solid performance ({mastery_score}% mastery across {attempts_count} attempts). "
                + (
                    f"Watch {repeated_mistake_count} repeated mistakes to push into Strong."
                    if has_repeated_mistakes
                    else "Continue periodic spaced revision to reach Strong."
                )
            )
        else:
            classification = "Developing"
            practice_requirement = "medium"
            classification_reason = (
                f"Moderate mastery ({mastery_score}% across {attempts_count} attempts, recent {recent_performance}%). "
                "Targeted practice will consolidate understanding."
            )

        raw_priority = (
            (100.0 - mastery_score) * 0.72
            + min(20.0, repeated_mistake_count * 5.0)
            + (12.0 if improvement_trend == "declining" else 0.0)
            + (8.0 if quiz_accuracy < weak_threshold else 0.0)
        )
        revision_priority = round(clamp(raw_priority, 5.0, 100.0), 1)

    return {
        "subjectId": subject_id,
        "subjectName": subject_name,
        "topicName": topic_name,
        "attemptsCount": attempts_count,
        "correctAnswers": correct_answers,
        "totalQuestionsAnswered": total_questions_answered,
        "repeatedMistakeCount": repeated_mistake_count,
        "quizAccuracy": quiz_accuracy,
        "recentPerformance": recent_performance,
        "revisionPerformance": revision_performance,
        "topicCompletionPct": round(topic_completion_pct, 1),
        "masteryScore": mastery_score,
        "classification": classification,
        "classificationReason": classification_reason,
        "revisionPriority": revision_priority,
        "improvementTrend": improvement_trend,
        "trendSlope": trend_slope,
        "practiceRequirement": practice_requirement,
        "lastPracticedAt": last_practiced_at,
        "sklearnUsed": sklearn_used_topic,
    }


def compute_consistency(study_metrics: Dict[str, Any]) -> float:
    active_days_14 = max(0, int(study_metrics.get("activeDaysLast14") or 0))
    completed_sessions = max(0, int(study_metrics.get("completedSessionsCount") or 0))
    total_sessions = max(0, int(study_metrics.get("totalSessionsCount") or 0))
    completed_tasks = max(0, int(study_metrics.get("completedTasksCount") or 0))
    total_tasks = max(0, int(study_metrics.get("totalTasksCount") or 0))
    current_streak = max(0, int(study_metrics.get("currentStreak") or 0))
    total_study_hours = max(0.0, float(study_metrics.get("totalStudyHours") or 0.0))

    if (
        active_days_14 == 0
        and completed_sessions == 0
        and completed_tasks == 0
        and current_streak == 0
        and total_study_hours <= 0.0
    ):
        return 0.0

    day_score = clamp((active_days_14 / 10.0) * 100.0)
    session_rate = (completed_sessions / total_sessions * 100.0) if total_sessions > 0 else (
        50.0 if active_days_14 > 0 else 0.0
    )
    task_rate = (completed_tasks / total_tasks * 100.0) if total_tasks > 0 else (
        50.0 if completed_sessions > 0 else 0.0
    )
    streak_score = clamp((current_streak / 14.0) * 100.0)

    consistency = 0.45 * day_score + 0.30 * session_rate + 0.15 * task_rate + 0.10 * streak_score
    return round(clamp(consistency), 1)


def analyze_student(payload: Dict[str, Any]) -> Dict[str, Any]:
    weights = normalize_weights(payload.get("weights"))
    weak_threshold = clamp(float(payload.get("weakThreshold") or 60.0), 20.0, 90.0)
    raw_topics = payload.get("topics") or []
    study_metrics = payload.get("studyMetrics") or {}

    analyzed_topics = [analyze_topic(t, weights, weak_threshold) for t in raw_topics]
    analyzed_topics.sort(key=lambda t: (-t["revisionPriority"], t["masteryScore"]))

    active_topics = [t for t in analyzed_topics if t["classification"] != "Not Started"]
    attempted_topics = [t for t in analyzed_topics if t["attemptsCount"] > 0]

    completed_topics_count = sum(
        1
        for t in analyzed_topics
        if t["classification"] in ("Strong", "Good") or t["topicCompletionPct"] >= 100.0
    )
    in_progress_topics_count = sum(
        1 for t in analyzed_topics if t["classification"] == "Developing"
    )
    revision_topics_count = sum(
        1 for t in analyzed_topics if t["classification"] == "Needs Improvement"
    )
    not_started_count = sum(
        1 for t in analyzed_topics if t["classification"] == "Not Started"
    )

    total_quizzes_attempted = sum(t["attemptsCount"] for t in analyzed_topics)
    total_questions_answered = sum(t["totalQuestionsAnswered"] for t in analyzed_topics)
    total_correct = sum(t["correctAnswers"] for t in analyzed_topics)

    if total_questions_answered > 0:
        avg_quiz_accuracy = round((total_correct / total_questions_answered) * 100.0, 1)
    elif attempted_topics:
        avg_quiz_accuracy = round(
            sum(t["quizAccuracy"] for t in attempted_topics) / len(attempted_topics), 1
        )
    else:
        avg_quiz_accuracy = 0.0

    academic_performance_score = (
        round(sum(t["masteryScore"] for t in active_topics) / len(active_topics), 1)
        if active_topics
        else 0.0
    )

    total_study_hours = round(max(0.0, float(study_metrics.get("totalStudyHours") or 0.0)), 1)
    consistency_score = compute_consistency(study_metrics)

    syllabus_completion_pct = (
        round(sum(t["topicCompletionPct"] for t in analyzed_topics) / len(analyzed_topics), 1)
        if analyzed_topics
        else 0.0
    )

    has_activity_data = bool(
        total_quizzes_attempted > 0
        or total_study_hours > 0.0
        or len(active_topics) > 0
        or consistency_score > 0.0
    )

    overall_progress_score = (
        round(
            clamp(
                0.55 * academic_performance_score
                + 0.25 * consistency_score
                + 0.20 * syllabus_completion_pct
            ),
            1,
        )
        if has_activity_data
        else 0.0
    )

    # Aggregate subject strengths and weaknesses from topic rows
    subject_groups: Dict[str, List[Dict[str, Any]]] = {}
    for t in analyzed_topics:
        subject_groups.setdefault(t["subjectName"], []).append(t)

    strong_subjects: List[Dict[str, Any]] = []
    weak_subjects: List[Dict[str, Any]] = []

    for subj_name, items in subject_groups.items():
        started = [x for x in items if x["classification"] != "Not Started"]
        if not started:
            continue
        avg_mastery = round(sum(x["masteryScore"] for x in started) / len(started), 1)
        weak_items = [x for x in started if x["classification"] == "Needs Improvement"]
        multi_attempt_items = [x for x in started if x["attemptsCount"] >= 2]

        if avg_mastery >= 75.0 and len(weak_items) == 0:
            strong_subjects.append(
                {
                    "subjectName": subj_name,
                    "score": avg_mastery,
                    "topicsCount": len(started),
                }
            )
        elif weak_items or (avg_mastery < weak_threshold and len(multi_attempt_items) > 0):
            weak_names = ", ".join(x["topicName"] for x in weak_items[:3])
            reason = (
                f"Average mastery {avg_mastery}% with weak topic(s): {weak_names}."
                if weak_names
                else f"Average mastery {avg_mastery}% across multiple attempted topics (below {weak_threshold}%)."
            )
            weak_subjects.append(
                {
                    "subjectName": subj_name,
                    "score": avg_mastery,
                    "reason": reason,
                }
            )

    strong_subjects.sort(key=lambda s: -s["score"])
    weak_subjects.sort(key=lambda s: s["score"])

    sklearn_used = SKLEARN_AVAILABLE and any(t["sklearnUsed"] for t in analyzed_topics)
    minimum_quiz_evidence_met = any(t["attemptsCount"] >= 2 for t in analyzed_topics)
    engine_mode = "sklearn_linear_regression" if sklearn_used else "weighted_statistical"

    for t in analyzed_topics:
        t.pop("sklearnUsed", None)

    return {
        "hasActivityData": has_activity_data,
        "overallProgressScore": overall_progress_score,
        "academicPerformanceScore": academic_performance_score,
        "learningConsistencyScore": consistency_score,
        "totalStudyHours": total_study_hours,
        "completedTopicsCount": completed_topics_count,
        "inProgressTopicsCount": in_progress_topics_count,
        "revisionTopicsCount": revision_topics_count,
        "notStartedTopicsCount": not_started_count,
        "totalQuizzesAttempted": total_quizzes_attempted,
        "avgQuizAccuracy": avg_quiz_accuracy,
        "strongSubjects": strong_subjects,
        "weakSubjects": weak_subjects,
        "weights": {k: round(weights[k], 4) for k in weights},
        "analysisMetadata": {
            "engineMode": engine_mode,
            "minimumQuizEvidenceMet": minimum_quiz_evidence_met,
            "sklearnUsed": sklearn_used,
            "dataPointsAnalyzed": total_quizzes_attempted + len(analyzed_topics),
        },
        "topics": analyzed_topics,
    }


def main() -> None:
    raw = sys.stdin.read()
    if not raw.strip():
        sys.stdout.write(json.dumps({"error": "Empty analysis payload."}))
        sys.exit(1)

    try:
        payload = json.loads(raw)
    except json.JSONDecodeError as exc:
        sys.stdout.write(json.dumps({"error": f"Invalid JSON payload: {exc}"}))
        sys.exit(1)

    result = analyze_student(payload)
    sys.stdout.write(json.dumps(result))


if __name__ == "__main__":
    main()
