#!/usr/bin/env python3
"""Extract exact supporting quotations from cached sources into claims.json.

Claim quotes are sliced from cached, checksum-locked source text using start/end
anchors. The script fails if an anchor is not found, so evidence cannot be
silently fabricated or drift from the retrieved source. Only short excerpts are
committed; full documents stay in the gitignored `.cache/sources` directory.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import (  # noqa: E402
    MEDICAL,
    SOURCE_CACHE,
    ensure_dirs,
    normalize_text,
    read_json,
    write_json,
)


def text_for(source_id: str, cache: dict[str, str]) -> str:
    if source_id not in cache:
        cache[source_id] = normalize_text((SOURCE_CACHE / "text" / f"{source_id}.txt").read_text(encoding="utf-8"))
    return cache[source_id]


# (claim_id, source_id, locator, start_anchor, end_anchor_or_None, applicability/limitation)
SPECS: list[tuple[str, str, str, str, str | None, str]] = [
    ("CLM-AHA1-DISPLAY", "aha-2007-part1", "Part I: recording/display format",
     "For standard-sized paper, at 25 mm/s recording speed, four 2.5-second columns", "continuous 10-second record.", "Display convention; digital zoom is not claimed as physical millimetre calibration."),
    ("CLM-AHA2-LEXICON", "aha-2007-part2", "Part II: Abstract",
     "This statement provides a concise list of diagnostic terms", "statements for the comparison of ECGs.", "Diagnostic lexicon, not a complete modern disease classification."),
    ("CLM-AHA3-RBBB-QRS", "aha-2009-part3", "Part III: Complete RBBB",
     "Complete RBBB 1. QRS duration greater than or equal to 120 ms in adults", "children less than 4 years of age.", "Adult threshold 120 ms; pediatric thresholds are age-specific."),
    ("CLM-AHA3-LBBB", "aha-2009-part3", "Part III: Complete LBBB",
     "Complete LBBB 1. QRS duration greater than or equal to 120 ms in adults", "absence of myocardial pathology.", "Criteria require compatible QRS morphology; not every wide QRS is LBBB."),
    ("CLM-AHA4-QT-LIMITS", "aha-2009-part4", "Part IV: QT interval normal limits",
     "prolonged QT: women, 460 ms or longer; men, longer than 450 ms", "390 ms or shorter.", "Rate-corrected thresholds; AHA notes practical compromise and limits vary by population/method."),
    ("CLM-AHA4-ST-DEP", "aha-2009-part4", "Part IV: ST-segment abnormalities",
     "Although it may be difficult to differentiate various causes of ST-segment abnormalities", "0.1 mV or more pronounced.", "Qualitative/quantitative ST depression threshold depends on age, sex and clinical context."),
    ("CLM-AHA4-UWAVE", "aha-2009-part4", "Part IV: The U wave",
     "Statements concerning the U wave should be included", "greater than that of the T wave.", "U-wave abnormalities are often subtle and nonspecific."),
    ("CLM-AHA4-QT-LONGEST-LEAD", "aha-2009-part4", "Part IV: QT measurement",
     "When the QT interval is measured in individual leads, the lead showing the longest QT should be used", "adjacent leads should be considered.", "T/U fusion may require alternative measurement leads/tangent method; measurement uncertainty remains."),
    ("CLM-AHA5-AMPLITUDE", "aha-2009-part5", "Part V: QRS voltage units",
     "Using normal standardization, 10 mm equals 1 mV", "1 mm equals 0.1 mV.", "Standard calibration: 10 mm = 1 mV."),
    ("CLM-AHA5-LVH-VOLTAGE", "aha-2009-part5", "Part V: LVH diagnostic criteria",
     "The ECG criteria for LVH shown in Table 1 have evolved over the years.", None, "Multiple voltage criteria exist and are not universally interchangeable."),
    ("CLM-AHA5-RVH", "aha-2009-part5", "Part V: Right ventricular hypertrophy",
     "Right ventricular hypertrophy (RVH) causes a displacement of the QRS vector", "anteriorly and often causes a delay in the R-wave peak in right precordial leads.", "ECG sensitivity for RVH is limited because LV forces dominate."),
    ("CLM-AHA6-STE-THRESH", "aha-2009-part6", "Part VI: Contiguous leads and J-point elevation",
     "require that ST-segment elevation be present in 2 or more contiguous leads", "0.1 mV in all other leads", "Legacy threshold statement; contemporary OMI/STEMI criteria may differ by age/sex/lead; clinical context required."),
    ("CLM-AHA6-STE-MEN40", "aha-2009-part6", "Part VI: Recommendations 1-3 (thresholds)",
     "For men 40 years of age and older, the threshold value for abnormal J-point elevation should be 0.2 mV", "0.1 mV (1 mm) in all other leads.", "Age/sex/lead-specific thresholds; not a stand-alone diagnosis."),
    ("CLM-AHA6-MULTIVESSEL", "aha-2009-part6", "Part VI: Recommendation on multivessel/left main ischemia",
     "When the resting ECG reveals ST-segment depression greater than 0.1 mV (1 mm) in 8 or more body surface leads", "left main coronary artery obstruction.", "Automated interpretation suggestion; requires clinical confirmation."),
    ("CLM-AHA6-POSTISCHEMIC-T", "aha-2009-part6", "Part VI: Postischemic T-wave changes",
     "Often, after ischemia and infarction, T waves become in-verted", "days to permanently.", "T-wave changes evolve over time and are not specific to one etiology."),
    ("CLM-NSR-FEATURES", "litfl-normal-sinus-rhythm-ecg-library", "Overview / ECG features",
     "Regular rhythm at a rate of 60-100 bpm", "QRS complexes < 100 ms wide", "Adult rate range; age-appropriate ranges differ in children."),
    ("CLM-SINUS-ARRHYTHMIA", "litfl-sinus-arrhythmia-ecg-library", "Characteristics",
     "Variation in the P-P interval of more than 120 ms", "Constant P-R interval", "Most often respiratory and physiological in the young; non-respiratory forms may be pathological."),
    ("CLM-SINUS-BRADY", "litfl-sinus-bradycardia-ecg-library", "Overview",
     "Sinus rhythm with a resting heart rate of < 60 bpm in adults", "below the normal range for age in children.", "Adult threshold; age-dependent in children."),
    ("CLM-SINUS-TACHY", "litfl-sinus-tachycardia-ecg-library", "Definition",
     "Sinus rhythm with resting heart rate (HR) > 100 bpm in adults", "above the normal range for age in children", "Usually secondary; clinical context is required."),
    ("CLM-SINUS-ARREST", "litfl-sinus-node-dysfunction-sick-sinus-syndrome", "ECG in sinus node dysfunction",
     "Sinus Arrest - pause > 3 seconds.", None, "Pause threshold from source; context/rhythm monitor correlation required."),
    ("CLM-SA-EXIT-BLOCK", "litfl-sinoatrial-exit-block-ecg-library", "Overview",
     "Sinoatrial exit block is due to failed propagation of pacemaker impulses beyond the SA node.", "dropped P waves).", "Only second-degree SA block types I and II are diagnosable from the surface ECG per source."),
    ("CLM-AF-FEATURES", "litfl-atrial-fibrillation-ecg-library", "ECG Features of Atrial Fibrillation",
     "ECG Features of Atrial Fibrillation Irregularly irregular rhythm", "coarse (amplitude > 0.5mm)", "QRS width may be wide with BBB/accessory pathway/aberrancy."),
    ("CLM-AFL-FEATURES", "litfl-atrial-flutter-ecg-library", "ECG features of atrial flutter",
     "ECG features of atrial flutter Narrow complex tachycardia", "Ventricular rate depends on AV conduction ratio", "Typical anticlockwise pattern described; atypical flutter patterns exist."),
    ("CLM-AT-FOCAL", "litfl-atrial-tachycardia-ecg-library", "Definition / ECG features",
     "ECG Features of Atrial Tachycardia Atrial rate > 100 bpm", "rate-related aberrant conduction)", "P-wave morphology mapping and clinical context needed to localize focus."),
    ("CLM-AT-AV-BLOCK", "litfl-atrial-tachycardia-ecg-library", "ECG Features of Atrial Tachycardia",
     "AV block may be present - this is generally a physiological response to the rapid atrial rate", "slow ventricular rate", "Exception noted for digoxin toxicity; context dependent."),
    ("CLM-MAT-FEATURES", "litfl-multifocal-atrial-tachycardia-mat-ecg-library", "Electrocardiographic Features",
     "Heart rate > 100 bpm (usually 100-150 bpm", "At least 3 distinct P-wave morphologies in the same lead.", "Requires several distinct P morphologies; not every irregular atrial rhythm is MAT."),
    ("CLM-PAC-NORMAL", "litfl-premature-atrial-complex-pac", "ECG features of PACs",
     "Abnormal (non-sinus) P wave usually followed by a normal QRS complex (< 120 ms)", None, "P wave may be hidden in preceding T wave."),
    ("CLM-PAC-ABERRANT-BLOCKED", "litfl-premature-atrial-complex-pac", "ECG features of PACs",
     "PACs may also be conducted aberrantly", "both cases", "Aberrant conduction typically RBBB-like; blocked PAC requires careful P-wave inspection."),
    ("CLM-PAC-RETROGRADE", "litfl-premature-atrial-complex-pac", "P wave morphology",
     "PACs arising close to the AV node", "PR interval < 120 ms is classified as a PJC", "Short PR <120 ms is classified as PJC by source."),
    ("CLM-PJC-FEATURES", "litfl-premature-junctional-complex-pjc", "Electrocardiographic Features",
     "PJCs have the following features:", "in leads II, III and aVF.", "Retrograde P timing may precede, coincide with or follow QRS."),
    ("CLM-JUNCTIONAL-ESCAPE", "litfl-junctional-escape-rhythm-ecg-library", "ECG features",
     "ECG features of Junctional Escape Rhythm", "No relationship between the QRS complexes and any preceding atrial activity", "Escape rhythm implies failure/slowing of higher pacemakers."),
    ("CLM-AJR-FEATURES", "litfl-accelerated-junctional-rhythm-ajr", "ECG Features of AJR",
     "ECG Features of AJR Narrow complex rhythm", "AV dissociation may be present with the ventricular rate usually greater than the atrial rate", "Rate terminology is arbitrary; retrograde P waves may be present."),
    ("CLM-SVT-DEF", "litfl-supraventricular-tachycardia-svt-ecg-library", "Definition",
     "The term supraventricular tachycardia (SVT) refers to any tachydysrhythmia", "regular atrioventricular tachycardias", "SVT is an umbrella term; QRS width alone does not classify origin."),
    ("CLM-WPW-FEATURES", "litfl-pre-excitation-syndromes-ecg-library", "ECG features of WPW in sinus rhythm",
     "ECG features of WPW in sinus rhythm PR interval < 120ms", "Pseudo-infarction pattern", "ECG pattern alone is WPW pattern; WPW syndrome requires compatible tachyarrhythmia."),
    ("CLM-PVC-FEATURES", "litfl-premature-ventricular-complex-pvc-ecg-library", "ECG features of PVCs",
     "A premature ventricular complex (PVC) is a premature beat arising from an ectopic focus within the ventricles.", "Usually followed by a full compensatory pause", "Morphology and pattern should be described separately from a clinical diagnosis."),
    ("CLM-PVC-COUPLET", "litfl-premature-ventricular-complex-pvc-ecg-library", "PVC patterns",
     "Couplet - two consecutive PVCs", None, "Pattern terminology; NSVT is three or more consecutive PVCs in the same source."),
    ("CLM-AIVR-FEATURES", "litfl-accelerated-idioventricular-rhythm-aivr", "ECG Features of AIVR",
     "ECG Features of AIVR Regular rhythm Rate typically 50-120 bpm", "Fusion and capture beats", "Rate overlaps VT at upper range; clinical context needed."),
    ("CLM-VT-FEATURES", "litfl-ventricular-tachycardia-monomorphic-ecg-library", "ECG features of monomorphic VT",
     "ECG features of monomorphic VT Regular, broad complex tachycardia", "AV dissociation (P and QRS complexes at different rates)", "Suggestive features support VT but do not replace clinical evaluation."),
    ("CLM-VT-CAPTURE-FUSION", "litfl-ventricular-tachycardia-monomorphic-ecg-library", "Other ECG features suggestive of VT",
     "Capture beats - occur when the sinoatrial node transiently", "hybrid complex of intermediate morphology", "Capture/fusion beats support AV dissociation and VT."),
    ("CLM-PVT-TDP", "litfl-polymorphic-vt-and-torsades-de-pointes-tdp", "Definitions",
     "Definitions Polymorphic ventricular tachycardia (PVT) is a form of ventricular tachycardia", "evidence of both PVT and QT prolongation", "QT prolongation is required for TdP; polymorphic VT without QT prolongation has other causes."),
    ("CLM-VF-FEATURES", "litfl-ventricular-fibrillation-vf-ecg-library", "ECG findings in Ventricular Fibrillation (VF)",
     "ECG findings in Ventricular Fibrillation (VF) Chaotic irregular deflections", "Rate 150 to 500 per minute", "Artifact can mimic VF; must correlate with clinical status and monitor."),
    ("CLM-CAPTURE-GENERAL", "litfl-fusion-beat-dressler-beat-ecg-library", "Fusion Beats",
     "A fusion beat occurs when a supraventricular and a ventricular impulse coincide", "intermediate width and morphology to the supraventricular and ventricular complexes.", "Fusion beats indicate competing supraventricular and ventricular foci."),
    ("CLM-AV-DISSOCIATION", "litfl-av-block-3rd-degree-complete-heart-block", "ECG features of complete heart block",
     "The ECG demonstrates complete AV dissociation", "with independent atrial and ventricular rates", "AV dissociation is a descriptive finding; its mechanism varies."),
    ("CLM-1AVB", "litfl-first-degree-heart-block-ecg-library", "Definition",
     "PR interval > 200ms (five small squares)", "in conduction from atria to ventricles", "PR >200 ms with preserved 1:1 conduction; measure in several beats."),
    ("CLM-MOBITZ1", "litfl-av-block-2nd-degree-mobitz-i-wenckebach-phenomenon", "Definition of Mobitz I block",
     "Progressive prolongation of the PR interval culminating in a non-conducted P wave", "PR interval is shortest immediately after dropped beat", "Fixed-ratio block may not reveal Mobitz type."),
    ("CLM-MOBITZ2", "litfl-av-block-2nd-degree-mobitz-ii-hay-block", "Definition of Mobitz II block",
     "A form of 2nd degree AV block in which there is intermittent non-conducted P waves", "The PR interval in the conducted beats remains constant", "Fixed-ratio block may result from either Mobitz I or II."),
    ("CLM-FIXED-AVB", "litfl-av-block-2nd-degree-fixed-ratio-blocks", "Fixed Ratio AV blocks",
     "Second degree heart block with a fixed ratio of P waves: QRS complexes", "either Mobitz I or Mobitz II conduction.", "Type cannot always be determined from a short fixed-ratio strip."),
    ("CLM-HIGH-GRADE-AVB", "litfl-av-block-2nd-degree-high-grade-av-block", "High Grade AV block",
     "Second degree heart block with a P:QRS ratio of 3:1 or higher", "producing an extremely slow ventricular rate.", "Some P-QRS relationship remains, unlike complete heart block."),
    ("CLM-3AVB-FEATURES", "litfl-av-block-3rd-degree-complete-heart-block", "ECG features of complete heart block",
     "ECG features of complete heart block Severe bradycardia due to absence of AV conduction", "with independent atrial and ventricular rates", "Complete absence of AV conduction; escape rhythm may be junctional or ventricular."),
    ("CLM-RBBB-FEATURES", "litfl-right-bundle-branch-block-rbbb-ecg-library", "ECG Diagnostic criteria",
     "ECG Diagnostic criteria QRS duration > 120ms", "Wide, slurred S wave in lateral leads (I, aVL, V5-6)", "RBBB criteria require appropriate lead morphology."),
    ("CLM-IRBBB-FEATURES", "litfl-right-bundle-branch-block-rbbb-ecg-library", "Incomplete RBBB",
     "Incomplete RBBB is defined as an RSR' pattern in V1-3 with QRS duration < 120ms.", None, "Common normal variant in children; differential includes Brugada pattern."),
    ("CLM-LBBB-FEATURES", "litfl-left-bundle-branch-block-lbbb-ecg-library", "ECG Diagnostic criteria",
     "ECG Diagnostic criteria QRS duration ≥ 120ms", "Prolonged R wave peak time > 60ms in leads V5-6", "LBBB alters QRS/ST-T interpretation and can mask infarction."),
    ("CLM-ILBBB-FEATURES", "litfl-left-bundle-branch-block-lbbb-ecg-library", "Incomplete LBBB",
     "Incomplete LBBB is diagnosed when typical LBBB morphology is associated with a QRS duration <120ms.", None, "Morphology must match LBBB."),
    ("CLM-LAFB-FEATURES", "litfl-left-anterior-fascicular-block-lafb-ecg-library", "ECG criteria",
     "ECG criteria Left axis deviation (usually -45 to -90 degrees)", "rS complexes in leads II, III, aVF", "Exclude other causes of left axis deviation."),
    ("CLM-LPFB-FEATURES", "litfl-left-posterior-fascicular-block-lpfb-ecg-library", "ECG Criteria",
     "ECG Criteria Right axis deviation (RAD) (> +90 degrees)", "Prolonged R wave peak time in aVF", "Diagnosis requires excluding other causes of right axis deviation."),
    ("CLM-LVH-NO-SINGLE", "litfl-left-ventricular-hypertrophy-lvh-ecg-library", "ECG Diagnostic criteria",
     "There is no single universally accepted ECG definition of LVH", "Sokolow-Lyon and Cornell criteria are among the most commonly used criteria", "High specificity, low sensitivity; voltage criteria vary."),
    ("CLM-LVH-SOKOLOW", "litfl-left-ventricular-hypertrophy-lvh-ecg-library", "Sokolow-Lyon criteria",
     "LVH by Sokolow-Lyon criteria: S wave in V1 + R wave in V5 ≥ 35mm", "supportive features (\"LV strain pattern\")", "One of several LVH criteria; non-voltage features increase confidence."),
    ("CLM-RVH-FEATURES", "litfl-right-ventricular-hypertrophy-rvh-ecg-library", "Electrocardiographic Features",
     "Diagnostic criteria Right axis deviation of +110° or more.", "QRS duration < 120ms (i.e. changes not due to RBBB).", "Voltage criteria do not apply reliably in the presence of RBBB."),
    ("CLM-BVH-FEATURES", "litfl-biventricular-hypertrophy-ecg-library", "Overview",
     "The ECG has a low sensitivity for the diagnosis of biventricular hypertrophy (BVH)", "additional features suggestive of RVH", "Low sensitivity because opposing ventricular forces cancel."),
    ("CLM-RAE-FEATURES", "litfl-right-atrial-enlargement-ecg-library", "ECG Criteria of Right Atrial Enlargement",
     "Right atrial enlargement produces a peaked P wave", "> 1.5 mm in V1 and V2", "Amplitude criteria in specified leads."),
    ("CLM-LAE-FEATURES", "litfl-left-atrial-enlargement-ecg-library", "ECG Criteria for Left Atrial Enlargement",
     "LAE produces a broad, bifid P wave in lead II", "terminal negative portion > 1mm deep", "P-wave criteria; association with AF is described by source."),
    ("CLM-BIATRIAL-FEATURES", "litfl-biatrial-enlargement-ecg-library", "Definition",
     "Biatrial enlargement is diagnosed when criteria for both right and left atrial enlargement are present", "combination of leads", "Requires both LAE and RAE criteria."),
    ("CLM-AXIS-RANGES", "litfl-ecg-axis-interpretation", "Axis definitions",
     "Normal Axis = QRS axis between -30° and +90°.", "Extreme Axis Deviation = QRS axis between -90° and 180°", "Pediatric axis ranges differ with age."),
    ("CLM-LAD-FEATURES", "litfl-left-axis-deviation-lad-ecg-library", "Left Axis Deviation",
     "Left Axis Deviation = QRS axis less than -30°.", None, "Axis is an ECG finding with multiple causes."),
    ("CLM-RAD-FEATURES", "litfl-right-axis-deviation-rad-ecg-library", "Right Axis Deviation",
     "Right Axis Deviation = QRS axis greater than +90°", None, "Axis is an ECG finding with multiple causes; normal in some children/thin adults."),
    ("CLM-LOW-VOLTAGE-FEATURES", "litfl-low-qrs-voltage-ecg-library", "Diagnostic criteria",
     "The QRS is said to be low voltage when:", "amplitudes of all the QRS complexes in the precordial leads are < 10 mm", "Limb vs precordial criteria are separate."),
    ("CLM-ALTERNANS-TRIAD", "litfl-low-qrs-voltage-ecg-library", "Causes",
     "massive pericardial effusion , which produces a triad of: Low voltage Tachycardia Electrical alternans", None, "Triad prompts urgent evaluation for tamponade; ECG finding alone is not diagnostic."),
    ("CLM-PRWP-FEATURES", "litfl-poor-r-wave-progression-prwp-ecg-library", "Overview",
     "PRWP is defined by R wave height ≤ 3 mm in V3", None, "Common, nonspecific; causes include prior anteroseptal MI, LVH, RVH, lead misplacement."),
    ("CLM-PR-INTERVAL", "litfl-pr-interval-ecg-library", "PR Interval",
     "The PR interval is the time from the onset of the P wave to the start of the QRS complex.", "first degree heart block is said to be present.", "Normal range 120-200 ms; short PR suggests pre-excitation or junctional rhythm."),
    ("CLM-SHORT-PR", "litfl-pr-interval-ecg-library", "PR Interval",
     "PR interval < 120 ms suggests pre-excitation", "AV nodal (junctional) rhythm", "Short PR is not diagnostic of WPW by itself."),
    ("CLM-QRS-WIDTH", "litfl-qrs-interval-ecg-library", "QRS Width",
     "Normal QRS width is 70-100 ms", "Broad complexes (QRS > 100 ms)", "Global QRS duration may be longer than single-lead measurement."),
    ("CLM-QT-MEASURE", "litfl-qt-interval-ecg-library", "How to measure the QT interval",
     "The QT interval is usually measured in either lead II or V5-6", "Smaller U waves and those that are separate from the T wave should be excluded", "Lead with longest QT should be used; U-wave fusion affects measurement."),
    ("CLM-QT-FORMULAS", "litfl-qt-interval-ecg-library", "Corrected QT interval (QTc)",
     "There are multiple formulas used to estimate QTc.", "Hodges formula: QT C = QT + 1.75 (heart rate - 60)", "No single formula is universally best; formula choice affects QTc."),
    ("CLM-QT-CAVEAT", "litfl-qt-interval-ecg-library", "Corrected QT interval (QTc)",
     "Bazett formula is the most commonly used due to its simplicity.", "provides an adequate correction for heart rates ranging from 60 - 100 bpm", "Bazett over-corrects at >100 bpm and under-corrects at <60 bpm."),
    ("CLM-QT-NORMAL", "litfl-qt-interval-ecg-library", "Normal QTc values",
     "Normal QTc values QTc is prolonged if > 440ms in men or > 460ms in women", "A useful rule of thumb is that a normal QT is less than half the preceding RR interval", "Sex-specific thresholds; short QT threshold also listed as <350 ms by source."),
    ("CLM-ST-SEGMENT", "litfl-st-segment-ecg-library", "S-T Segment",
     "The ST segment is the flat, isoelectric section of the ECG", "The most important cause of ST segment abnormality (elevation or depression) is myocardial ischaemia or infarction", "ST changes have many causes and require clinical context."),
    ("CLM-T-WAVE-NORMAL", "litfl-t-wave-ecg-library", "Normal T wave characteristics",
     "Upright in all leads except aVR and V1", "Duration relates to QT interval", "Normal T wave is concordant; amplitude limits differ by sex/lead."),
    ("CLM-U-WAVE-NORMAL", "litfl-u-wave-ecg-library", "Overview / Features of Normal U waves",
     "The U wave is a small (0.5 mm) deflection immediately following the T wave", "Maximum normal amplitude of the U wave is 1-2 mm", "U-wave origin is uncertain; best seen in V2-V3."),
    ("CLM-J-POINT", "litfl-j-point-ecg-library", "J point",
     "The J point marks the end of the QRS complex", "particularly in healthy young males.", "J-point elevation can be normal or pathological depending on lead/age/sex/morphology."),
    ("CLM-RATE-CALC", "litfl-ecg-rate-interpretation", "Understanding paper speeds",
     "The standard paper speed is 25mm/sec", "1500 SMALL squares = 300 LARGE squares = 1 minute", "Paper speed changes must be accounted for; digital displays use explicit scale."),
    ("CLM-RATE-RWAVE", "litfl-ecg-rate-interpretation", "Calculating rate",
     "Rate = Number of R waves (rhythm strip) X 6", "average rate over a ten-second period", "Multiple rate methods; irregular rhythms require average/counting methods."),
    ("CLM-EXAM-CALIBRATION", "litfl-ecg-exam-template", "ECG type and recording",
     "ECG type and recording 12 lead vs rhythm strip, rate (normal 25 mm/s)", "Calibration (5mm wide, 10mm high = 1mV)", "Template for systematic ECG review."),
    ("CLM-EXAM-SYSTEMATIC", "litfl-ecg-exam-template", "Systematic checklist",
     "Seven step approach to rhythm analysis", "P wave Present ?", "Systematic checklist is educational; not a diagnostic algorithm by itself."),
    ("CLM-LEAD-POSITION", "litfl-ecg-lead-positioning", "12-lead Precordial lead placement",
     "V1 : 4th intercostal space (ICS), RIGHT margin of the sternum", "V6 : 5th ICS, mid-axillary line (same level as V4)", "Standard precordial placement; misplacement causes artifact/pseudo-pathology."),
    ("CLM-ANTERIOR-MI", "litfl-anterior-myocardial-infarction-ecg-library", "ECG Features of Anterior STEMI",
     "ECG Features of Anterior STEMI", "Reciprocal ST depression in inferior leads (mainly III and aVF)", "Anterior STEMI can have absent reciprocal changes; clinical correlation required."),
    ("CLM-INFERIOR-MI", "litfl-inferior-stemi-ecg-library", "ECG diagnostic criteria",
     "ECG diagnostic criteria ST elevation in leads II, III, aVF", "Progressive development of Q waves in II, III, aVF", "Inferior MI may associate with RV infarction and AV block."),
    ("CLM-LATERAL-MI", "litfl-lateral-stemi-ecg-library", "How to recognise a lateral STEMI",
     "How to recognise a lateral STEMI ST elevation in the lateral leads (I, aVL, V5-6).", None, "Reciprocal inferior changes depend on high-lateral involvement."),
    ("CLM-HIGH-LATERAL-MI", "litfl-high-lateral-stemi-ecg-library", "ECG Features",
     "ECG Features ST elevation primarily localised to leads I, aVL +/- V2", "most pronounced in lead III", "High-lateral STEMI pattern."),
    ("CLM-POSTERIOR-MI", "litfl-posterior-myocardial-infarction-ecg-library", "ECG diagnostic criteria",
     "ECG diagnostic criteria As the posterior myocardium is not directly visualised", "Dominant R wave (R/S ratio > 1) in V2", "Confirmed by posterior leads V7-9 when available."),
    ("CLM-LV-ANEURYSM", "litfl-left-ventricular-aneursym-ecg-library", "ECG Features of Left Ventricular Aneurysm",
     "ECG Features of Left Ventricular Aneurysm ST elevation seen > 2 weeks following an acute myocardial infarction", "Usually associated with well-formed Q- or QS waves", "Persistent ST elevation after MI; requires clinical/imaging correlation."),
    ("CLM-Q-WAVE-PATH", "litfl-q-wave-ecg-library", "Pathological Q Waves",
     "Q waves are considered pathological if:", "Pathological Q waves usually indicate current or prior myocardial infarction.", "Q-wave criteria can be mimicked by cardiomyopathy, rotation and lead misplacement; clinical correlation required."),
    ("CLM-AHA4-TWAVE-REPORT", "aha-2009-part4", "Part IV: T-wave abnormality reporting",
     "The ECG report should include a description of T-wave abnormalities", "more likely to be associated with a specific cause.", "Reporting guidance; nonspecific ST-T changes require clinical correlation."),
    ("CLM-AHA4-INVERTED-U", "aha-2009-part4", "Part IV: U wave",
     "An inverted U wave in leads V2 through V5 is abnormal", "acute ischemia or in the presence of hypertension", "U-wave inversion can be subtle; not an isolated diagnostic finding."),
    ("CLM-NSR-MECHANISM", "litfl-normal-sinus-rhythm-ecg-library", "Overview of normal sinus rhythm",
     "Pacemaking impulses arise from the sino-atrial node", "AV-node and His-Purkinje system", "Simplified conduction sequence for education."),
    ("CLM-PACEMAKER-DUAL", "litfl-pacemaker-rhythms-normal-patterns", "Dual Chamber Pacing",
     "Dual Chamber Pacing Dependent on areas begin paced.", "only p wave, only QRS complex, or both.", "Absence of paced complexes may reflect native conduction, not failure."),
    ("CLM-U-INVERTED", "litfl-u-wave-ecg-library", "Abnormalities of the U wave",
     "Inverted U waves U-wave inversion is abnormal", "presence of heart disease", "Common causes include CAD, hypertension, valvular disease; context required."),
    ("CLM-DIFFERENTIAL-STE", "litfl-ecg-differential-diagnosis-ecg-library", "ST segment elevation differential",
     "ST segment elevation in V1 Left Ventricular Hypertrophy (LVH)", "Coronary vasospasm", "Differential list, not a diagnostic algorithm."),
    ("CLM-LBBB-DISCORDANCE", "litfl-left-bundle-branch-block-lbbb-ecg-library", "Associated features",
     "Associated features include: Left axis deviation (LAD); Poor R wave progression in precordial leads, and Appropriate discordance", "discussed below", "Secondary ST-T changes are expected in LBBB and complicate ischemia interpretation."),
    ("CLM-ISCHEMIA-ST", "litfl-myocardial-ischaemia-ecg-library", "Morphology of ST Depression",
     "Morphology of ST Depression", "ST depression ≥ 1 mm is more specific and conveys a worse prognosis.", "Task-force thresholds; depends on clinical context."),
    ("CLM-ISCHEMIA-T", "litfl-myocardial-ischaemia-ecg-library", "T wave inversion",
     "T wave inversion may be considered to be evidence of myocardial ischaemia if:", "Dynamic - not present on old ECG or changing over time", "T-wave inversion must be interpreted with QRS dominance and dynamics."),
    ("CLM-BER-FEATURES", "litfl-benign-early-repolarisation-ecg-library", "ECG Features",
     "ECG Features Widespread concave ST elevation", "No reciprocal ST depression to suggest Occlusion MI", "Common in young healthy patients; can mimic pericarditis/MI."),
    ("CLM-PERICARDITIS-FEATURES", "litfl-pericarditis-ecg-library", "Characteristic ECG changes",
     "Characteristic ECG changes Widespread concave ST elevation and PR depression", "Reciprocal ST depression and PR elevation in lead aVR (± V1)", "Serial changes and clinical context required."),
    ("CLM-PR-SEGMENT", "litfl-pr-segment-ecg-library", "PR segment abnormalities",
     "The characteristic changes of acute pericarditis are:", "Absence of reciprocal ST depression elsewhere.", "PR depression is most characteristic of acute pericarditis; atrial ischemia is another cause."),
    ("CLM-PE-FEATURES", "litfl-ecg-changes-in-pulmonary-embolism", "ECG Features",
     "ECG Features: Sinus tachycardia", "Right axis deviation (16%).", "Findings are neither sensitive nor specific; PE remains a clinical diagnosis."),
    ("CLM-PE-LIMITATIONS", "litfl-ecg-changes-in-pulmonary-embolism", "ECG Features",
     "S I Q III T III pattern", "neither sensitive nor specific for PE", "Classic pattern cannot rule in/out PE."),
    ("CLM-BRUGADA-TYPE1", "litfl-brugada-syndrome-ecg-library", "Diagnostic Criteria",
     "Diagnostic Criteria Type 1 Coved ST segment elevation >2mm in >1 of V1-V3 followed by a negative T wave.", "This is the only ECG abnormality that is potentially diagnostic.", "Type 1 pattern alone requires clinical criteria for Brugada syndrome diagnosis."),
    ("CLM-BRUGADA-CLINICAL", "litfl-brugada-syndrome-ecg-library", "Diagnostic Criteria",
     "This ECG abnormality must be associated with one of the following clinical criteria to make the diagnosis:", "Syncope.", "Clinical criteria required; ECG sign in isolation has uncertain significance."),
    ("CLM-SHORT-QT-DEF", "litfl-short-qt-syndrome-ecg-library", "Diagnosis",
     "At present, there are no diagnostic criteria for SQTS.", "characteristic findings on the 12-lead ECG.", "Diagnosis integrates symptoms, family history and ECG."),
    ("CLM-SHORT-QT-VISKIN", "litfl-short-qt-syndrome-ecg-library", "Diagnosis",
     "QTc intervals < 330 ms in males or < 340 ms in females should be considered diagnostic of SQTS", "supported by symptoms or family history", "Proposed approach from cited review, not a universal guideline."),
    ("CLM-HYPERK-EARLY", "litfl-hyperkalaemia-ecg-library", "Overview / ECG features",
     "Hyperkalaemia is defined as a serum potassium level of > 5.2 mmol/L.", "The earliest manifestation of hyperkalaemia is an increase in T wave amplitude.", "ECG changes correlate imperfectly with potassium level."),
    ("CLM-HYPERK-PROGRESSION", "litfl-hyperkalaemia-ecg-library", "ECG features of hyperkalaemia",
     "ECG features of hyperkalaemia Peaked T waves", "QRS widening with bizarre QRS morphology", "Life-threatening at high potassium; urgent clinical management."),
    ("CLM-HYPOK-DEF", "litfl-hypokalaemia-ecg-library", "Overview",
     "Hypokalaemia is defined as a serum potassium level of < 3.5 mmol/L.", None, "Definition threshold; ECG changes correlate imperfectly with potassium level."),
    ("CLM-HYPOK-FEATURES", "litfl-hypokalaemia-ecg-library", "ECG features of hypokalaemia",
     "ECG features of hypokalaemia (K < 2.7 mmol/L)", "Apparent long QT interval due to fusion of T and U waves (= long QU interval)", "Apparent QT prolongation may represent QU fusion."),
    ("CLM-PACEMAKER-PATTERNS", "litfl-pacemaker-rhythms-normal-patterns", "ECG Features",
     "Features of the paced ECG are:", "Ventricular Pacing Pacing spike precedes the QRS complex.", "Pacing spikes may be subtle in bipolar leads."),
    ("CLM-PACEMAKER-MALFUNCTION", "litfl-pacemaker-malfunction-ecg-library", "Pacemaker malfunction",
     "NB. If the patient's native heart rate is above the pacemaker threshold", "capture failure cannot be recognised on the ECG.", "Native rhythm above threshold can mask capture/output failure."),
    ("CLM-PACEMAKER-CAPTURE", "litfl-pacemaker-malfunction-ecg-library", "Failure to capture",
     "Failure to capture occurs when paced stimulus does not result in myocardial depolarisation", None, "Failure to capture can have multiple causes."),
    ("CLM-PACEMAKER-SENSING", "litfl-pacemaker-malfunction-ecg-library", "Problems with Sensing",
     "Undersensing occurs when the pacemaker fails to sense native cardiac activity", "presence of pacing spikes within QRS complexes is suggestive of undersensing", "Oversensing inhibits pacing; ECG may be subtle."),
    ("CLM-LEAD-REVERSAL", "litfl-ecg-limb-lead-reversal-ecg-library", "LA/RA reversal",
     "LA/RA reversal With reversal of the LA and RA electrodes", "Lead aVF remains unchanged", "Lead reversal can simulate pathology; check P/QRS/T concordance."),
    ("CLM-MOTION-ARTIFACT", "litfl-ecg-motion-artefacts-ecg-library", "Overview",
     "Motion artefact due to tremor or shivering can obscure the waveforms of the ECG or simulate pathology", "making ECG interpretation difficult", "Tremor can mimic AF/flutter; inspect all leads and clinical context."),
    ("CLM-LUDB-ANNOTATION", "physionet-ludb", "Data Description",
     "The boundaries of P, T waves and QRS complexes were manually annotated by cardiologists for all 200 records.", None, "Manual delineation per lead; project does not claim independent physician review of curated cases."),
    ("CLM-QTDB-ANNOTATION", "physionet-qtdb", "Data Description / annotation files",
     ".q1c manually determined waveform boundary measurements for selected beats (annotator 1 only -- second pass)", None, "Selected beats only; q1c second-pass annotator 1."),
    ("CLM-MITDB-ANNOTATION", "physionet-mitdb", "Overview / Data Description",
     "Each recording includes expert-reviewed reference annotations", "approximately 110,000 beat annotations across the database.", "Reference beat annotations, not overall clinical diagnosis."),
    ("CLM-MITDB-ANNOTATION-REVIEW", "physionet-mitdb", "Data Description",
     "Initial beat labels were generated automatically.", "produce the reference annotations", "Two cardiologists reviewed/corrected labels and resolved disagreements by consensus."),
    ("CLM-VFDB-ANNOTATION", "physionet-vfdb", "Annotations in the MIT-BIH Malignant Ventricular Fibrillation Database",
     "The reference annotation (.atr) files contain only rhythm labels (no beat labels).", None, "Rhythm-change annotations only; no beat annotations."),
    ("CLM-PTBXL-LABELS", "physionet-ptb-xl", "Data Description / statements",
     "The dataset is complemented by extensive metadata on demographics, infarction characteristics, likelihoods for diagnostic ECG statements", "annotated signal properties.", "Likelihoods are dataset metadata, not independently verified probabilities."),
    ("CLM-CHAPMAN-LABELS", "physionet-chapman", "Data Description",
     "contains 12-lead ECGs of 45,152 patients with a 500 Hz sampling rate", "all labeled by professional experts.", "Whole-record labels, not beat-level annotations."),
    ("CLM-LUDB-DELINEATION", "physionet-ludb", "Methods",
     "The boundaries of P, T waves and QRS complexes were manually annotated by cardiologists for all 200 records.", None, "Per-lead manual annotation; source does not claim every lead has identical beats."),
    ("CLM-WAP-MIGRATION", "pmc-wandering-atrial-pacemaker", "Introduction/discussion of WAP mechanism",
     "In the WAP rhythm, the pacemaker wanders", "P waves on an ECG are presented in different configurations.", "Educational case report wording; does not by itself establish whether a given ECG represents migration confined to the SA node region versus migration toward the AV junction."),
    ("CLM-WAP-BENIGN", "pmc-wandering-atrial-pacemaker", "Abstract",
     "Wandering atrial pacemaker (WAP) is a benign atrial arrhythmia", None, "Single case-report context in a patient with electrical injury; not a population guideline."),
    ("CLM-ECT-ATRIAL-RHYTHM", "litfl-p-wave-ecg-library", "Inverted P Waves",
     "P-wave inversion in the inferior leads indicates a non-sinus origin of the P waves.", "origin is within the atria (e.g. ectopic atrial rhythm ):", "P-wave morphology interpretation requires multiple leads and clinical context."),
    ("CLM-AT-PAROXYSMAL", "litfl-atrial-tachycardia-ecg-library", "Pathophysiology of FAT",
     "May be paroxysmal or sustained", "tachycardia-induced cardiomyopathy", "Focal atrial tachycardia may be paroxysmal or sustained; duration is not established by a short ECG snapshot."),
    ("CLM-PVC-MULTIFOCAL", "litfl-premature-ventricular-complex-pvc-ecg-library", "Classification",
     "Multifocal - arising from two or more ectopic foci; multiple QRS morphologies", None, "Terminology describes PVC morphology/origin; requires multi-lead inspection and is not a clinical diagnosis by itself."),
    ("CLM-PARASYSTOLE-DEF", "pmc-ventricular-parasystole", "Introduction",
     "Ventricular parasystoles are a rare cardiac arrhythmia", "occasional fusion beats.", "Case-report/educational review context; parasystole diagnosis requires continuous rhythm analysis and expert confirmation."),
    ("CLM-VENTRICULOPHASIC", "pmc-ventriculophasic-response", "Abstract: Background",
     "The ventriculophasic response (VR) refers to shortening of sinus cycle length during heart block when a QRS complex is interposed between 2 P waves.", None, "Physiologic response observed in heart block; distinction from sinus arrhythmia requires beat-level P-P analysis."),
    ("CLM-RECIPROCAL-ECHO", "pmc-echo-reciprocal-beats", "Case discussion",
     "In fact, these were groups of retrograde P waves", "producing an echo beat", "Single case report of dual AV nodal pathways; reciprocal beats require expert electrophysiologic interpretation."),
    ("CLM-INTERPOLATED-PVC", "pmc-interpolated-pvc", "Comments",
     "An interpolated PVC is one that occurs between two sinus beats without a compensatory pause", "P-P interval remains approximately constant.", "May be accompanied by concealed retrograde conduction and PR prolongation of the following sinus beat."),
    ("CLM-POSTEXTRASYSTOLIC-T", "pmc-postextrasystolic-t-wave", "Abstract",
     "Ventricular premature complexes (VPCs) elicit electrocardiographic changes in the repolarization of the first post-extrasystolic normal beat.", None, "Post-extrasystolic repolarization changes are common and nonspecific; prognostic use is research context and requires expert review."),
    ("CLM-J-DEPRESSION", "litfl-j-point-ecg-library", "Abnormalities of the J point",
     "Elevation or depression of the J point is seen with the various causes of ST segment abnormality", None, "J-point depression has multiple causes; isolated J-point depression needs clinical correlation."),
    ("CLM-J-DEVIATE", "litfl-j-point-ecg-library", "The J point",
     "The J point may deviate from the baseline in early repolarization", "or digitalis effect.", "J-point deviation is nonspecific and requires lead/clinical context."),
    ("CLM-JUVENILE-T-PAEDIATRIC", "litfl-t-wave-ecg-library", "Paediatric T waves",
     "Inverted T-waves in the right precordial leads (V1-3) are a normal finding in children", "dominance of right ventricular forces", "Age-dependent normal variant; anterior T-wave inversion beyond childhood may indicate pathology and requires expert evaluation."),
    ("CLM-PERSISTENT-JUVENILE-T", "litfl-t-wave-ecg-library", "Persistent Juvenile T-wave Pattern",
     "Persistent juvenile T-waves are asymmetric, shallow (<3mm) and usually limited to leads V1-3", None, "Describes persistent juvenile pattern in adults; not specific and requires clinical correlation."),
    ("CLM-ATRIAL-ABNORMALITY-P", "litfl-p-wave-ecg-library", "Overview",
     "Atrial abnormalities are most easily seen in the inferior leads (II, III and aVF) and lead V1", "as the P waves are most prominent in these leads.", "General P-wave assessment principle; nonspecific atrial abnormality remains a descriptive ECG finding."),
    ("CLM-ESC-2022-SCOPE", "esc-2022-va-scd", "ESC guideline landing page: scope statement",
     "This document presents an update of the 2015 ESC Guidelines for the management of patients with ventricular arrhythmias (VA)", "prevention of sudden cardiac death (SCD).", "Only the public ESC landing-page scope statement was retrieved; full guideline PDF returned 403 during retrieval and is not cached. Not used for specific thresholds."),
    ("CLM-MINZDRAV-BRADY-DEF", "minzdrav-2025-bradyarrhythmias", "Section 1.1 Definition (ID 160_2, 2025)",
     "Брадиаритмии (БА) - группа нарушений ритма и проводимости сердца", "блокадой проведения импульсов [9].", "Russian Ministry of Health clinical recommendations 2025 (adult bradyarrhythmias); short quote from official PDF; not physician re-verified for this app."),
    ("CLM-MINZDRAV-SND-SPECTRUM", "minzdrav-2025-bradyarrhythmias", "Section 1.5 Classification (ID 160_2, 2025)",
     "ДСУ объединяет спектр аритмий:", "синусно-предсердная блокада (СПБ), которую разделяют на:", "Russian clinical recommendations 2025 spectrum list; not a substitute for individual clinical evaluation."),
]


GUIDELINE_CLAIMS = MEDICAL / "evidence" / "guideline_claims.json"
CARD_CLAIMS = MEDICAL / "evidence" / "card_claims.json"


def guideline_specs() -> list[tuple[str, str, str, str, str | None, str]]:
    """Quote specs from clinical guidelines/statements/consensus documents (task T2.3).

    Kept as data because each entry also lists the taxonomy topics it supports,
    which build_knowledge_cards.py reads.
    """
    if not GUIDELINE_CLAIMS.exists():
        return []
    return [
        (g["claim_id"], g["source_id"], g["locator"], g["start"], g.get("end"), g["applicability_limits"])
        for g in read_json(GUIDELINE_CLAIMS)["claims"]
    ]


def card_section_specs() -> list[tuple[str, str, str, str, str | None, str]]:
    """Quote specs cited by the full card sections in card_sections.json (task T2.4)."""
    if not CARD_CLAIMS.exists():
        return []
    return [
        (c["claim_id"], c["source_id"], c["locator"], c["start"], c.get("end"), c["applicability_limits"])
        for c in read_json(CARD_CLAIMS)["claims"]
    ]


def main() -> int:
    ensure_dirs()
    registry = read_json(MEDICAL / "sources" / "sources.json")
    sources = {s["id"]: s for s in registry["sources"]}
    cache: dict[str, str] = {}
    claims: list[dict[str, Any]] = []
    errors: list[str] = []
    seen: set[str] = set()
    for claim_id, source_id, locator, start, end, limits in SPECS + guideline_specs() + card_section_specs():
        if claim_id in seen:
            errors.append(f"duplicate claim id {claim_id}")
            continue
        seen.add(claim_id)
        if source_id not in sources:
            errors.append(f"{claim_id}: unknown source {source_id}")
            continue
        src = sources[source_id]
        try:
            text = text_for(source_id, cache)
        except FileNotFoundError:
            errors.append(f"{claim_id}: missing cache for {source_id}")
            continue
        s_idx = text.find(start)
        if s_idx < 0:
            errors.append(f"{claim_id}: start anchor not found in {source_id}: {start[:90]!r}")
            continue
        if end:
            e_idx = text.find(end, s_idx + len(start))
            if e_idx < 0:
                errors.append(f"{claim_id}: end anchor not found in {source_id}: {end[:90]!r}")
                continue
            quote = text[s_idx : e_idx + len(end)]
        else:
            quote = start
        if len(quote) > 1100:
            errors.append(f"{claim_id}: quote too long ({len(quote)} chars); shorten anchors")
            continue
        claim = {
            "claim_id": claim_id,
            "source_id": source_id,
            "document_title": src.get("title"),
            "url": src["url"],
            "doi": src.get("doi"),
            "pmid": src.get("pmid"),
            "document_version": src.get("version") or src.get("date_modified") or src.get("year"),
            "publication_date": src.get("date_published") or src.get("year"),
            "retrieved_date": src.get("access_date"),
            "locator": locator,
            "quote": quote,
            "local_source_checksum_sha256": src["content_sha256"],
            "license": src["license"],
            "verification_status": "source_verified_by_automation",
            "verification_note": "Exact quote found in checksum-locked source cache by scripts/medical/validate_sources.py; semantic/expert medical review is tracked separately and not implied.",
            "expert_review_status": "not_expert_reviewed",
            "applicability_limits": limits,
        }
        claims.append(claim)
        print(f"OK {claim_id} [{source_id}] {len(quote)} chars")
    if errors:
        print("\nERRORS:", file=sys.stderr)
        for e in errors:
            print(" -", e, file=sys.stderr)
        return 1
    write_json(
        MEDICAL / "evidence" / "claims.json",
        {
            "schema_version": "1.0.0",
            "note": "Every claim stores a short exact quotation and locator in a retrieved primary/educational source. Automated quote and checksum verification is not physician review.",
            "claims": sorted(claims, key=lambda c: c["claim_id"]),
        },
    )
    print(f"Wrote {len(claims)} claims")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
