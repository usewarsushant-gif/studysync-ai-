export interface AttendanceSubjectStats {
  totalClasses: number;
  attendedClasses: number;
  absentClasses: number;
  manualCount: number;
  verifiedCount: number;
  percentage: number;
  shortage: boolean;
  classesNeeded: number;
}

/**
 * Computes exact subject attendance percentage, shortage status,
 * manual vs verified breakdown, and consecutive classes required
 * to reach the target percentage.
 */
export function computeSubjectAttendanceStats(
  records: Array<{ status: string; sourceType: string }>,
  targetPercentage: number
): AttendanceSubjectStats {
  const safeTarget = Math.min(99, Math.max(1, Math.round(targetPercentage || 75)));
  let attendedClasses = 0;
  let absentClasses = 0;
  let manualCount = 0;
  let verifiedCount = 0;

  for (const r of records) {
    if (r.status === 'present') attendedClasses += 1;
    else if (r.status === 'absent') absentClasses += 1;

    if (r.sourceType === 'verified') verifiedCount += 1;
    else manualCount += 1;
  }

  const totalClasses = attendedClasses + absentClasses;
  const percentage =
    totalClasses > 0 ? Number(((attendedClasses / totalClasses) * 100).toFixed(1)) : 100;
  const shortage = totalClasses > 0 && percentage < safeTarget;

  let classesNeeded = 0;
  if (shortage) {
    // Solve (attended + x) / (total + x) >= target / 100
    // => 100*attended + 100*x >= target*total + target*x
    // => x * (100 - target) >= target*total - 100*attended
    const numerator = safeTarget * totalClasses - 100 * attendedClasses;
    const denominator = 100 - safeTarget;
    classesNeeded = Math.max(0, Math.ceil(numerator / denominator));
  }

  return {
    totalClasses,
    attendedClasses,
    absentClasses,
    manualCount,
    verifiedCount,
    percentage,
    shortage,
    classesNeeded,
  };
}
