# Medical Data Integrity Report

- Published real ECG records: 175 across 7 datasets
- Signal bytes: 40358746
- 100% signal validation: PASS
- 100% annotation validation: PASS
- Reference measurements validation: PASS
- Cases validation: PASS
- Duplicate detection: PASS

| Validator | Passed | Errors | Counts |
|---|---|---|---|
| annotations | True | 0 | `{"records_checked": 175}` |
| cases | True | 0 | `{"cases_checked": 175, "tasks": 230}` |
| coverage | True | 0 | `{"additional_topics": 19, "draft_topics": 0, "expert_reviewed_topics": 0, "mandatory_topics": 113, "mandatory_with_real_ecg": 92, "mandatory_with_tasks": 92, "publishable_topics": 132, "source_linked_topics": 0, "source_verified_topics": 0, "total_topics": 132, "validation_flags": {"annotations": true, "cases": true, "curriculum": true, "duplicates": true, "knowledge": true, "licenses": true, "measurements": true, "public_sync": true, "schemas": true, "signals": true, "sources": true}}` |
| curriculum | True | 0 | `{"levels": 5, "modules": 10, "quiz_questions": 85}` |
| duplicates | True | 0 | `{"records_checked": 175, "repeated_patient_groups": 0}` |
| knowledge | True | 0 | `{"cards": 132, "criteria": 94, "mapping_rules": 285}` |
| licenses | True | 0 | `{"claims": 491, "datasets": 8, "sources": 119}` |
| measurements | True | 0 | `{"records_checked": 175, "records_with_measurements": 52}` |
| public_sync | True | 0 | `{"files_checked": 183, "records_checked": 175}` |
| schemas | True | 0 | `{"annotations": 175, "cases": 175, "measurements": 175, "records": 175}` |
| signals | True | 0 | `{"records_checked": 175, "selected_records": 175, "total_samples": 6294373}` |
| sources | True | 0 | `{"claims": 491, "sources": 119}` |

## Datasets

| Dataset | Version | Records | License | DOI |
|---|---|---|---|---|
| ptb-xl | 1.0.3 | 81 | CC-BY-4.0 | 10.13026/kfzx-aw45 |
| ptb-xl-plus | 1.0.1 | 81 | CC-BY-4.0 | 10.13026/g6h6-7g88 |
| chapman | 1.0.0 | 28 | CC-BY-4.0 | 10.13026/wgex-er52 |
| ludb | 1.0.1 | 43 | ODC-By-1.0 | 10.13026/eegm-h675 |
| mit-bih-arrhythmia | 1.0.0 | 7 | ODC-By-1.0 | 10.13026/C2F305 |
| vfdb | 1.0.0 | 1 | ODC-By-1.0 | 10.13026/C22P44 |
| qtdb | 1.0.0 | 2 | ODC-By-1.0 | 10.13026/C24K53 |
| ecg-fragment-dangerous-arrhythmia | 1.0.0 | 13 | ODC-By-1.0 | 10.13026/kpfg-xs25 |
