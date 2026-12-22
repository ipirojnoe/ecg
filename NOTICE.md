# Attribution notice

## Real ECG datasets

The application publishes a small curated subset (175 records) of real digital ECGs. Dataset licenses: CC BY 4.0 / ODC-By 1.0 only. Waveform data and annotations remain subject to the upstream licenses:

- **PTB-XL, a large publicly available electrocardiography dataset, v1.0.3** — PhysioNet, DOI [10.13026/kfzx-aw45](https://doi.org/10.13026/kfzx-aw45), CC BY 4.0. Original publication: Wagner P, et al. PTB-XL, a large publicly available electrocardiography dataset. Scientific Data 7, 154 (2020). The dataset provides 100 Hz and 500 Hz versions; the published records use the 500 Hz version.
- **PTB-XL+, a comprehensive electrocardiographic feature dataset, v1.0.1** — PhysioNet, DOI [10.13026/g6h6-7g88](https://doi.org/10.13026/g6h6-7g88), CC BY 4.0. Only automatic Marquette 12SL statements and SNOMED mapping metadata are attached to selected PTB-XL records; they are not physician labels.
- **ECG Fragment Database for Exploration of Dangerous Arrhythmia, v1.0.0** — PhysioNet, DOI [10.13026/kpfg-xs25](https://doi.org/10.13026/kpfg-xs25), ODC-By 1.0. Short single-lead dangerous-arrhythmia fragments (2_Special_Form_VTTdP category) with no beat annotations.
- **Chapman–Shaoxing–Ningbo 12-lead ECG database, v1.0.0** — PhysioNet, DOI [10.13026/wgex-er52](https://doi.org/10.13026/wgex-er52), CC BY 4.0. Original publication: Zheng J, et al. A 12-lead electrocardiogram database for arrhythmia study. Scientific Data 9, 538 (2022) (see PhysioNet page for exact citation).
- **Lobachevsky University Electrocardiography Database (LUDB), v1.0.1** — PhysioNet, DOI [10.13026/eegm-h675](https://doi.org/10.13026/eegm-h675), ODC-By 1.0. Original publication: Kalyakulina A, et al. LUDB: a new open-access validation tool for electrocardiogram delineation algorithms. IEEE Access 8:186181-186190 (2020).
- **MIT-BIH Arrhythmia Database, v1.0.0** — PhysioNet, DOI [10.13026/C2F305](https://doi.org/10.13026/C2F305), ODC-By 1.0. Moody GB, Mark RG. The impact of the MIT-BIH Arrhythmia Database. IEEE Eng Med Biol 20(3):45-50 (2001).
- **MIT-BIH Malignant Ventricular Ectopy Database (VFDB), v1.0.0** — PhysioNet, DOI [10.13026/C22P44](https://doi.org/10.13026/C22P44), ODC-By 1.0.
- **QT Database (QTDB), v1.0.0** — PhysioNet, DOI [10.13026/C24K53](https://doi.org/10.13026/C24K53), ODC-By 1.0.

Record-level source URLs, checksums and exact upstream file paths are stored in `medical/datasets/records/*.json` and `medical/datasets/download_manifest.json`.

## Bundled font

`public/fonts/ubuntu-derivative-ecg-trainer.woff2` ("Ubuntu derivative ECG Trainer") is a modified version of the Ubuntu font 0.869: reduced character set, normal width, weights 400–700, WOFF2 format. Copyright 2011, 2022, 2023 Canonical Ltd. It is licensed under the Ubuntu Font Licence 1.0, not under the MIT license of the code; the text is in `public/fonts/UBUNTU-FONT-LICENCE.txt`. Ubuntu and Canonical are registered trademarks of Canonical Ltd.; this project is not affiliated with Canonical.

## Medical sources

All medical statements in `medical/evidence/claims.json` carry `claim_id`, source ID, URL/DOI, locator, exact short quotation, retrieval date and checksum. Primary references include:

- Kligfield P, et al. Recommendations for the Standardization and Interpretation of the Electrocardiogram. Part I and Part II. Circulation 2007;115:1306-1332. DOI 10.1161/CIRCULATIONAHA.106.180200 / 10.1161/CIRCULATIONAHA.106.180201.
- Surawicz B, et al. Part III: Intraventricular Conduction Disturbances. Circulation 2009;119:e235-e240. DOI 10.1161/CIRCULATIONAHA.108.191095.
- Rautaharju PM, et al. Part IV: The ST Segment, T and U Waves, and the QT Interval. Circulation 2009;119:e241-e250. DOI 10.1161/CIRCULATIONAHA.108.191096.
- Hancock EW, et al. Part V: Electrocardiogram Changes Associated With Cardiac Chamber Hypertrophy. Circulation 2009;119:e251-e261. DOI 10.1161/CIRCULATIONAHA.108.191097.
- Wagner GS, et al. Part VI: Acute Ischemia/Infarction. Circulation 2009;119:e262-e270. DOI 10.1161/CIRCULATIONAHA.108.191098.
- LITFL ECG Library pages (https://litfl.com/ecg-library/), short attributed educational quotations only.
- PhysioNet dataset documentation pages for provenance and annotation methodology.
- PMC article short quotations for additional draft-topic definitions (ventriculophasic response, echo/reciprocal beats, interpolated PVC, ventricular parasystole, wandering atrial pacemaker, post-extrasystolic T-wave changes); exact source metadata/URLs are in `medical/sources/sources.json`.
- Russian Ministry of Health clinical recommendations «Брадиаритмии и нарушения проводимости» (ID 160_2, 2025) and «Острый инфаркт миокарда с подъемом сегмента ST электрокардиограммы» (ID 157_5), short attributed quotations from the official PDFs; ESC 2022 guideline landing-page scope statement (full ESC PDF was blocked by HTTP 403 and is not cached).
- Russian Society of Cardiology clinical guidelines published in «Российский кардиологический журнал» under CC BY 4.0: Острый коронарный синдром без подъема сегмента ST электрокардиограммы (2024; doi:10.15829/1560-4071-2025-6319); Фибрилляция и трепетание предсердий (2025; doi:10.15829/1560-4071-2025-6668); Наджелудочковые тахикардии (2025; doi:10.15829/1560-4071-2025-6448); Желудочковые нарушения ритма сердца. Внезапная сердечная смерть (2025; doi:10.15829/1560-4071-2025-6670).
- 2023 ESC Guidelines for the management of acute coronary syndromes (doi:10.1093/eurheartj/ehad191); 2024 ESC Guidelines for the management of atrial fibrillation (doi:10.1093/eurheartj/ehae176); Fourth Universal Definition of Myocardial Infarction (2018) (doi:10.1093/eurheartj/ehy462): short attributed quotations.

Third-party documents are not bundled; the full registry is `medical/sources/sources.json`, the quotations with their locators, checksums and access dates are in `medical/evidence/claims.json`.
