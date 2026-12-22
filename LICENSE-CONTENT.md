# Content licensing

This repository separates licenses for software and medical/educational content:

- **Software code, schemas, scripts, tests and build configuration** are licensed under the MIT License (see `LICENSE`).
- **Original educational text, knowledge cards, criteria, lessons and case descriptions created by this project** are licensed under Creative Commons Attribution 4.0 International (CC BY 4.0), https://creativecommons.org/licenses/by/4.0/.
- **Derived ECG datasets** retain their upstream licenses and attribution requirements:
  - PTB-XL 1.0.3 — CC BY 4.0 (DOI 10.13026/kfzx-aw45)
  - PTB-XL+ 1.0.1 — CC BY 4.0 (DOI 10.13026/g6h6-7g88; only 12SL statements and SNOMED mapping metadata)
  - Chapman–Shaoxing–Ningbo 1.0.0 — CC BY 4.0 (DOI 10.13026/wgex-er52)
  - LUDB 1.0.1 — ODC-By 1.0 (DOI 10.13026/eegm-h675)
  - MIT-BIH Arrhythmia Database 1.0.0 — ODC-By 1.0 (DOI 10.13026/C2F305)
  - MIT-BIH Malignant Ventricular Ectopy Database 1.0.0 — ODC-By 1.0 (DOI 10.13026/C22P44)
  - QT Database 1.0.0 — ODC-By 1.0 (DOI 10.13026/C24K53)
  - ECG Fragment Database for Exploration of Dangerous Arrhythmia 1.0.0 — ODC-By 1.0 (DOI 10.13026/kpfg-xs25)
    See `NOTICE.md` and each record's `license` / `license_url` metadata for attribution details.
- **Third-party medical sources** (AHA/ACC/HRS statements, LITFL pages, PhysioNet documentation, guidelines) remain under their original copyright/licenses. Only short attributed quotations are stored in `medical/evidence/claims.json`; full documents are NOT redistributed and live only in the gitignored `.cache/sources` directory.
- **Dataset waveforms** are redistributed only as selected public-domain-licensed / openly licensed derived records with checksums and attribution; they are not a full mirror of any PhysioNet database.

This project is for education only and is not a medical device or clinical decision support system.
