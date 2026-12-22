/** Number of distinct ECG records behind the published cases. */
export function uniqueEcgCount(cases: ReadonlyArray<{ ecg_id: string }>): number {
  return new Set(cases.map((c) => c.ecg_id)).size;
}
