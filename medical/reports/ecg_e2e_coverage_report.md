# ECG E2E Coverage Report

- Total unique real ECGs: 175
- Stratified manifest sample: 105 (60.0%, minimum 20%)
- Manifest constraints: `{'all_annotation_types_represented': True, 'all_medical_sections_represented': True, 'boundary_duration_both_ends': True, 'boundary_fs_both_ends': True, 'boundary_leads_both_ends': True, 'min_20_percent': True, 'one_per_dataset': True, 'one_per_lead_layout': True, 'one_per_represented_diagnosis': True, 'one_per_source_format': True, 'rare_diagnoses_all_records_included': True}`
- Actual Playwright results: not attached to this report yet (run npm run test:e2e, then generate_report.py --playwright-json).

## Diagnosis strata

| Diagnosis | Total | Selected | Rare all included |
|---|---|---|---|
| DX-001 | 80 | 42 | None |
| DX-002 | 8 | 5 | None |
| DX-003 | 12 | 9 | None |
| DX-004 | 9 | 5 | None |
| DX-005 | 3 | 1 | None |
| DX-007 | 3 | 2 | None |
| DX-008 | 3 | 2 | None |
| DX-009 | 4 | 2 | None |
| DX-010 | 12 | 8 | None |
| DX-011 | 1 | 1 | True |
| DX-012 | 3 | 2 | None |
| DX-013 | 1 | 1 | True |
| DX-014 | 1 | 1 | True |
| DX-016 | 1 | 1 | True |
| DX-017 | 1 | 1 | True |
| DX-018 | 4 | 3 | None |
| DX-019 | 9 | 7 | None |
| DX-020 | 10 | 9 | None |
| DX-021 | 5 | 3 | None |
| DX-022 | 1 | 1 | True |
| DX-023 | 3 | 1 | None |
| DX-024 | 7 | 7 | None |
| DX-025 | 3 | 3 | None |
| DX-026 | 5 | 3 | None |
| DX-027 | 3 | 2 | None |
| DX-028 | 2 | 2 | True |
| DX-030 | 5 | 4 | None |
| DX-031 | 3 | 1 | None |
| DX-032 | 5 | 4 | None |
| DX-033 | 5 | 3 | None |
| DX-034 | 1 | 1 | True |
| DX-035 | 1 | 1 | True |
| DX-036 | 4 | 3 | None |
| DX-037 | 2 | 2 | True |
| DX-038 | 1 | 1 | True |
| DX-042 | 15 | 7 | None |
| DX-043 | 5 | 2 | None |
| DX-044 | 5 | 4 | None |
| DX-045 | 3 | 2 | None |
| DX-046 | 2 | 2 | True |
| DX-047 | 6 | 5 | None |
| DX-048 | 3 | 1 | None |
| DX-049 | 5 | 2 | None |
| DX-050 | 2 | 2 | True |
| DX-051 | 1 | 1 | True |
| DX-053 | 3 | 2 | None |
| DX-056 | 7 | 6 | None |
| DX-058 | 2 | 2 | True |
| DX-059 | 3 | 3 | None |
| DX-060 | 24 | 17 | None |
| DX-061 | 1 | 1 | True |
| DX-062 | 1 | 1 | True |
| DX-064 | 26 | 18 | None |
| DX-065 | 6 | 3 | None |
| DX-066 | 3 | 2 | None |
| DX-067 | 3 | 3 | None |
| DX-070 | 8 | 6 | None |
| DX-071 | 9 | 6 | None |
| DX-072 | 15 | 12 | None |
| DX-073 | 3 | 2 | None |
| DX-074 | 6 | 5 | None |
| DX-075 | 3 | 2 | None |
| DX-076 | 7 | 6 | None |
| DX-077 | 2 | 2 | True |
| DX-078 | 23 | 19 | None |
| DX-079 | 4 | 2 | None |
| DX-080 | 1 | 1 | True |
| DX-081 | 8 | 6 | None |
| DX-082 | 12 | 10 | None |
| DX-083 | 5 | 3 | None |
| DX-084 | 4 | 4 | None |
| DX-085 | 3 | 2 | None |
| DX-086 | 4 | 2 | None |
| DX-087 | 3 | 2 | None |
| DX-088 | 3 | 2 | None |
| DX-089 | 7 | 5 | None |
| DX-090 | 3 | 3 | None |
| DX-091 | 9 | 6 | None |
| DX-092 | 4 | 2 | None |
| DX-093 | 5 | 3 | None |
| DX-094 | 5 | 3 | None |
| DX-095 | 3 | 2 | None |
| DX-096 | 4 | 2 | None |
| DX-100 | 3 | 1 | None |
| DX-101 | 1 | 1 | True |
| DX-102 | 7 | 6 | None |
| DX-103 | 1 | 1 | True |
| DX-106 | 26 | 9 | None |
| DX-109 | 6 | 3 | None |
| DX-110 | 1 | 1 | True |
| DX-112 | 1 | 1 | True |
| DX-113 | 1 | 1 | True |
| EXT-18 | 5 | 2 | None |
| EXT-19 | 9 | 8 | None |
