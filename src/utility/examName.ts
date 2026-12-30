// Exams were named "Final Exam" until 2.17; saved names from then read as "Exam".
export const examName = (name: string): string => name.replace(/^final exam(?=\s*$|\s+[-–]\s)/i, "Exam");
