#!/usr/bin/env python3
"""Build medical knowledge cards for all 113 mandatory and additional topics.

Cards are generated from the taxonomy plus curated, claim-linked summaries: mandatory topics come from
medical/knowledge/card_sections.json (task T2.4), methodological topics (EXT-*) from SPECS below.
Topics without a verified extracted source stay as explicit draft skeletons:
they are retained in the classifier but never filled with unsupported text.
"""
from __future__ import annotations

import sys
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import MEDICAL, read_json, write_json  # noqa: E402

TAXONOMY = MEDICAL / "taxonomy" / "taxonomy.json"
CLAIMS = MEDICAL / "evidence" / "claims.json"
LIMITS_RU = MEDICAL / "evidence" / "applicability_limits_ru.json"
GUIDELINE_CLAIMS = MEDICAL / "evidence" / "guideline_claims.json"
CARD_SECTIONS = MEDICAL / "knowledge" / "card_sections.json"
CRITERIA = MEDICAL / "criteria" / "criteria.json"
RECORDS_DIR = MEDICAL / "datasets" / "records"
OUT = MEDICAL / "knowledge" / "cards.json"


def s(text: str, *claims: str) -> dict[str, Any]:
    return {"text": text, "claim_ids": list(claims)}


def card_spec(*, definition, claims, required=None, additional=None, mechanism=None, algorithm=None, differential=None, mistakes=None, leads=None, synonyms=None, clinical=None, caveats=None):
    return {
        "definition": definition,
        "claims": list(claims),
        "required": required or [],
        "additional": additional or [],
        "mechanism": mechanism,
        "algorithm": algorithm or [],
        "differential": differential or [],
        "mistakes": mistakes or [],
        "leads": leads or [],
        "synonyms": synonyms or [],
        "clinical": clinical,
        "caveats": caveats or [],
    }


SPECS: dict[str, dict[str, Any]] = {
    # Additional curriculum
    "EXT-01": card_spec(definition=s("Импульс возникает в синоатриальном узле и через АВ-узел и систему Гиса–Пуркинье проходит к желудочкам.", "CLM-NSR-MECHANISM"), claims=["CLM-NSR-MECHANISM"], required=[s("Порядок возбуждения: синусовый узел, предсердия, АВ-узел, система Гиса–Пуркинье, желудочки.", "CLM-NSR-MECHANISM")], leads=["II"]),
    "EXT-02": card_spec(definition=s("Стандартная запись идёт со скоростью 25 мм/с при усилении 10 мм/мВ. На листе с 12 отведениями помещаются 4 колонки по 2,5 с.", "CLM-AHA1-DISPLAY", "CLM-EXAM-CALIBRATION"), claims=["CLM-AHA1-DISPLAY", "CLM-EXAM-CALIBRATION", "CLM-LEAD-POSITION"], required=[s("При 25 мм/с калибровочный сигнал имеет ширину 5 мм и высоту 10 мм, это 1 мВ. На стандартном листе с 12 отведениями 4 колонки по 2,5 с.", "CLM-EXAM-CALIBRATION", "CLM-AHA1-DISPLAY")]),
    "EXT-03": card_spec(definition=s("Запись делают в 12 отведениях. Из них 3 стандартных от конечностей (I, II, III), 3 усиленных (aVR, aVL, aVF) и 6 грудных (V1–V6). Точки наложения электродов заданы стандартом.", "CLM-AHA1-12-LEADS", "CLM-LEAD-POSITION"), claims=["CLM-LEAD-POSITION"], required=[s("12 отведений: I, II, III, aVR, aVL, aVF, V1–V6. Электрод V1 ставят в 4-м межреберье у правого края грудины, V6 в 5-м межреберье по средней подмышечной линии.", "CLM-AHA1-12-LEADS", "CLM-LEAD-POSITION")], leads=["I", "II", "III", "aVR", "aVL", "aVF", "V1", "V2", "V3", "V4", "V5", "V6"]),
    "EXT-04": card_spec(definition=s("PR отражает проведение от предсердий к желудочкам, QRS — деполяризацию желудочков, QT — их деполяризацию вместе с реполяризацией.", "CLM-PR-INTERVAL", "CLM-QRS-WIDTH", "CLM-QT-MEASURE"), claims=["CLM-PR-INTERVAL", "CLM-QRS-WIDTH", "CLM-QT-MEASURE", "CLM-T-WAVE-NORMAL"], required=[s("В норме PR длится 120–200 мс, QRS 70–100 мс. QT измеряют от начала QRS до конца T в отведении, где он самый длинный.", "CLM-PR-INTERVAL", "CLM-QRS-WIDTH", "CLM-QT-MEASURE")]),
    "EXT-05": card_spec(definition=s("При стандартной скорости 25 мм/с 1 малая клетка равна 40 мс, большая 200 мс, а 5 больших клеток составляют 1 с.", "CLM-RATE-CALC"), claims=["CLM-RATE-CALC", "CLM-EXAM-CALIBRATION", "CLM-AHA1-DISPLAY"], required=[s("При 25 мм/с 1 мм соответствует 40 мс, а 5 мм — 200 мс. При стандартной калибровке 10 мм соответствуют 1 мВ.", "CLM-RATE-CALC", "CLM-EXAM-CALIBRATION")]),
    "EXT-06": card_spec(definition=s("Частоту считают по большим или малым клеткам между зубцами R либо по числу зубцов R за десять секунд, умноженному на 6. При нерегулярном ритме лучше подходит подсчёт зубцов.", "CLM-RATE-CALC", "CLM-RATE-RWAVE"), claims=["CLM-RATE-CALC", "CLM-RATE-RWAVE"], required=[s("Разделите 300 на число больших клеток между соседними R или 1500 на число малых. Другой способ: число R в десятисекундной полосе умножьте на 6.", "CLM-RATE-CALC", "CLM-RATE-RWAVE")]),
    "EXT-07": card_spec(definition=s("Нормальная ось лежит между −30° и +90°. Левее −30° говорят об отклонении влево, правее +90° — об отклонении вправо. Положение оси зависит от возраста.", "CLM-AXIS-RANGES"), claims=["CLM-AXIS-RANGES", "CLM-LAD-FEATURES", "CLM-RAD-FEATURES"], required=[s("Ось QRS оценивают по соотношению зубцов QRS в отведениях от конечностей: I, II, aVF. Норма от −30° до +90°.", "CLM-AXIS-RANGES")], leads=["I", "II", "aVF"]),
    "EXT-08": card_spec(definition=s("QTc считают по формулам Базетта, Фридеричиа, Фрамингемской или Ходжеса, и они не равнозначны. Формула Базетта завышает QTc при тахикардии и занижает при брадикардии.", "CLM-QT-FORMULAS", "CLM-QT-CAVEAT"), claims=["CLM-QT-FORMULAS", "CLM-QT-CAVEAT", "CLM-QT-NORMAL"], required=[s("Базетт: QT/√RR. Фридеричиа: QT/∛RR. Фрамингемская: QT + 0,154 × (1 − RR). Ходжес: QT + 1,75 × (ЧСС − 60). RR в секундах.", "CLM-QT-FORMULAS"), s("Формула Базетта точна примерно при 60–100 в мин, за этими пределами она даёт смещённый результат.", "CLM-QT-CAVEAT")]),
    "EXT-09": card_spec(definition=s("Порядок разбора: калибровка и скорость, ЧСС, ритм, ось, зубец P, интервал PR, QRS, ST-T и QT, зубец U, признаки гипертрофии, неотложные признаки.", "CLM-EXAM-SYSTEMATIC", "CLM-EXAM-CALIBRATION"), claims=["CLM-EXAM-SYSTEMATIC", "CLM-EXAM-CALIBRATION", "CLM-LEAD-POSITION"], required=[s("Проверьте тип записи, калибровку, ЧСС, регулярность, ось, зубец P, PR, QRS, ST-T, QT, зубец U и признаки гипертрофии.", "CLM-EXAM-SYSTEMATIC")]),
    "EXT-10": card_spec(definition=s("Калий выше 5,2 ммоль/л (гиперкалиемия) или ниже 3,5 ммоль/л (гипокалиемия) даёт на ЭКГ характерные изменения, но их выраженность не строго соответствует уровню калия.", "CLM-HYPERK-EARLY", "CLM-HYPOK-DEF", "CLM-HYPOK-FEATURES"), claims=["CLM-HYPERK-EARLY", "CLM-HYPERK-PROGRESSION", "CLM-HYPOK-DEF", "CLM-HYPOK-FEATURES"], required=[s("При гиперкалиемии сначала растёт амплитуда T, затем расширяется QRS и появляется синусовая волна. ЭКГ может оставаться нормальной.", "CLM-HYPERK-EARLY", "CLM-HYPERK-PROGRESSION"), s("Гипокалиемия — это калий ниже 3,5 ммоль/л, но ЭКГ обычно меняется, когда он ниже 2,7 ммоль/л. Видны депрессия ST, плоские или отрицательные T, выраженные зубцы U и кажущееся удлинение QT (интервал QU).", "CLM-HYPOK-DEF", "CLM-HYPOK-FEATURES")]),
    "EXT-11": card_spec(definition=s("Для диагноза нужны и характерная ЭКГ, и клинические критерии. На ЭКГ типа 1 виден куполообразный подъём ST больше 2 мм с отрицательным T более чем в одном из отведений V1–V3.", "CLM-BRUGADA-TYPE1", "CLM-BRUGADA-CLINICAL"), claims=["CLM-BRUGADA-TYPE1", "CLM-BRUGADA-CLINICAL"], required=[s("Тип 1: куполообразный подъём ST больше 2 мм более чем в одном из отведений V1–V3, за ним отрицательный T.", "CLM-BRUGADA-TYPE1"), s("Нужны и клинические критерии: документированная фибрилляция желудочков или полиморфная желудочковая тахикардия, семейный анамнез, обмороки и другие.", "CLM-BRUGADA-CLINICAL")], leads=["V1", "V2", "V3"]),
    "EXT-12": card_spec(definition=s("Единых диагностических критериев нет. Диагноз ставят по симптомам, семейному анамнезу и ЭКГ; предложены пороги QTc меньше 330 мс у мужчин и меньше 340 мс у женщин.", "CLM-SHORT-QT-DEF", "CLM-SHORT-QT-VISKIN"), claims=["CLM-SHORT-QT-DEF", "CLM-SHORT-QT-VISKIN", "CLM-QT-NORMAL", "CLM-AHA4-QT-LIMITS"], required=[s("QT короткий и не меняется с частотой так, как это бывает в норме; зубцы T остроконечные, сегмент ST короткий или отсутствует. Учитывают симптомы и семейный анамнез.", "CLM-SHORT-QT-DEF", "CLM-SHORT-QT-VISKIN")], caveats=[s("Пороги в источниках разные: LITFL меньше 350 мс, AHA 390 мс и меньше, Viskin меньше 330 мс у мужчин и 340 мс у женщин. Одного общего правила нет.", "CLM-QT-NORMAL", "CLM-AHA4-QT-LIMITS", "CLM-SHORT-QT-VISKIN")]),
    "EXT-13": card_spec(definition=s("Чаще всего при ТЭЛА находят синусовую тахикардию. Возможны блокада правой ножки, перегрузка правого желудочка, отклонение оси вправо, сочетание S1Q3T3 и отрицательные T в V1–V4 или нижних отведениях.", "CLM-PE-FEATURES", "CLM-PE-LIMITATIONS"), claims=["CLM-PE-FEATURES", "CLM-PE-LIMITATIONS"], required=[s("Синусовая тахикардия. Перегрузка правого желудочка: отрицательные T в V1–V4, иногда и в нижних отведениях. Возможны S1Q3T3 и отклонение оси вправо.", "CLM-PE-FEATURES", "CLM-PE-LIMITATIONS"), s("Сочетание S1Q3T3 нечувствительно и неспецифично. ЭКГ не подтверждает и не исключает ТЭЛА.", "CLM-PE-LIMITATIONS")], leads=["I", "III", "V1", "V2", "V3", "V4"]),
    "EXT-14": card_spec(definition=s("У одного признака на ЭКГ бывает несколько причин. Например, подъём ST в V1 и распространённый подъём ST встречаются при разных состояниях.", "CLM-DIFFERENTIAL-STE"), claims=["CLM-DIFFERENTIAL-STE"], required=[s("Подъём ST в V1 бывает при гипертрофии левого желудочка, блокаде левой ножки, переднеперегородочном инфаркте, инфаркте правого желудочка, синдроме Бругада и ТЭЛА. Распространённый подъём — при обширном инфаркте, перикардите, ранней реполяризации, аневризме и вазоспазме.", "CLM-DIFFERENTIAL-STE")]),
    "EXT-15": card_spec(definition=s("Фибрилляция желудочков, полиморфная желудочковая тахикардия, в том числе «пируэт», картина Бругада, острый подъём ST и другие угрожающие изменения требуют немедленно оценить состояние пациента.", "CLM-VF-FEATURES", "CLM-PVT-TDP", "CLM-BRUGADA-TYPE1"), claims=["CLM-VF-FEATURES", "CLM-PVT-TDP", "CLM-BRUGADA-TYPE1", "CLM-AHA6-STE-THRESH"], required=[s("Фибрилляция желудочков: хаотичные волны без P, QRS и T. «Пируэт»: полиморфная желудочковая тахикардия с удлинением QT. Картина Бругада: куполообразный подъём ST в V1–V3. Ишемия: подъём ST выше порога.", "CLM-VF-FEATURES", "CLM-PVT-TDP", "CLM-BRUGADA-TYPE1", "CLM-AHA6-STE-THRESH")]),
    "EXT-16": card_spec(definition=s("Если на записи несколько диагнозов, каждый описывают отдельным заключением и учитывают, как они влияют друг на друга. Автоматически сводить их к одному нельзя.", "CLM-AHA2-LEXICON", "CLM-EXAM-SYSTEMATIC"), claims=["CLM-AHA2-LEXICON", "CLM-EXAM-SYSTEMATIC"], required=[s("Словарь заключений содержит основные и дополнительные формулировки, уточнения и формулировки для сравнения ЭКГ.", "CLM-AHA2-LEXICON")]),
    "EXT-17": card_spec(definition=s("В словаре заключений AHA есть формулировки для сравнения ЭКГ. Повторные записи помогают отличить острые изменения от хронических.", "CLM-AHA2-LEXICON", "CLM-AHA6-POSTISCHEMIC-T"), claims=["CLM-AHA2-LEXICON", "CLM-AHA6-POSTISCHEMIC-T"], required=[s("Сравнивайте с предыдущей ЭКГ: как изменились ST-T и зубцы Q.", "CLM-AHA2-LEXICON", "CLM-AHA6-POSTISCHEMIC-T")]),
    "EXT-18": card_spec(definition=s("Синусовый ритм 60–100 в мин, нормальная ось, PR 120–200 мс, QRS уже 100 мс, патологических изменений ST-T и QT нет.", "CLM-NSR-FEATURES", "CLM-PR-INTERVAL", "CLM-QRS-WIDTH"), claims=["CLM-NSR-FEATURES", "CLM-PR-INTERVAL", "CLM-QRS-WIDTH", "CLM-AXIS-RANGES"], required=[s("Синусовый ритм 60–100 в мин, нормальный зубец P, PR 120–200 мс, QRS 70–100 мс, ось от −30° до +90°.", "CLM-NSR-FEATURES", "CLM-PR-INTERVAL", "CLM-QRS-WIDTH", "CLM-AXIS-RANGES")]),
    "EXT-19": card_spec(definition=s("Разметку в открытых наборах данных делали по-разному: в LUDB и QTDB вручную, в MIT-BIH эксперты разметили отдельные комплексы, в VFDB размечен только ритм. Готовым клиническим диагнозом она не служит.", "CLM-LUDB-ANNOTATION", "CLM-QTDB-ANNOTATION", "CLM-MITDB-ANNOTATION", "CLM-VFDB-ANNOTATION"), claims=["CLM-LUDB-ANNOTATION", "CLM-QTDB-ANNOTATION", "CLM-MITDB-ANNOTATION", "CLM-MITDB-ANNOTATION-REVIEW", "CLM-VFDB-ANNOTATION"], required=[s("LUDB: кардиологи вручную отметили границы P, QRS и T во всех 200 записях.", "CLM-LUDB-ANNOTATION"), s("QTDB q1c: границы вручную отмечены у выбранных комплексов, это второй проход аннотатора 1.", "CLM-QTDB-ANNOTATION"), s("MIT-BIH: разметку отдельных комплексов проверили эксперты. VFDB: размечен только ритм, отдельные комплексы не размечены.", "CLM-MITDB-ANNOTATION", "CLM-VFDB-ANNOTATION")]),
}


def differential_blocks(section: dict[str, Any], sections: dict[str, dict[str, Any]], names: dict[str, str]) -> list[dict[str, Any]]:
    """«Topic B: what distinguishes B» for every linked topic, so that A→B and B→A never contradict each other."""
    blocks = []
    for link in section["differential"]:
        topic = link["taxonomy_id"]
        if topic == section["taxonomy_id"]:
            raise RuntimeError(f"{topic}: differential diagnosis links the topic to itself")
        if "override" in link:
            block = dict(link["override"])
        else:
            other = sections[topic]
            mark = other["distinguishing_mark"]
            block = {"text": f"{other.get('short_name', names[topic])}: {mark['text']}.", "claim_ids": list(mark["claim_ids"])}
        block["taxonomy_ids"] = [topic]
        blocks.append(block)
    return blocks


def section_specs(names: dict[str, str]) -> dict[str, dict[str, Any]]:
    """Card specifications of the mandatory topics from the reviewable source file."""
    sections = {c["taxonomy_id"]: c for c in read_json(CARD_SECTIONS)["cards"]}
    return {
        topic: card_spec(
            definition=c["definition"],
            claims=c["supporting_claim_ids"],
            required=c["mandatory_features"],
            additional=c["additional_features"],
            mechanism=c["mechanism"],
            algorithm=c["recognition_algorithm"],
            differential=differential_blocks(c, sections, names),
            mistakes=c["common_mistakes"],
            leads=c["key_leads"],
            synonyms=c["synonyms"],
            clinical=c["clinical_significance"],
            caveats=c["criteria_limitations"],
        )
        for topic, c in sections.items()
    }


def own_claims(spec: dict[str, Any], *linked: list[str]) -> set[str]:
    """Claims about the topic itself: everything except claims cited only in the differential diagnosis.

    Limits of the excluded claims concern another topic; they are listed on the card of that topic.
    """
    blocks = [spec["definition"], spec["mechanism"], spec["clinical"]]
    for name in ("required", "additional", "algorithm", "mistakes", "caveats"):
        blocks += spec[name]
    own = set(spec["claims"]).union(*linked)
    return own.union(*(block["claim_ids"] for block in blocks if block))


def main() -> int:
    taxonomy = read_json(TAXONOMY)["items"]
    claims = {c["claim_id"]: c for c in read_json(CLAIMS)["claims"]}
    limits_ru = {x["claim_id"]: x for x in read_json(LIMITS_RU)["limits"]}

    def limit_ru(claim_id: str) -> str:
        entry = limits_ru.get(claim_id)
        if entry is None or entry["original"] != claims[claim_id]["applicability_limits"]:
            raise RuntimeError(f"{claim_id}: applicability_limits has no current Russian translation in medical/evidence/applicability_limits_ru.json")
        return entry["text_ru"]
    # Guideline/statement/consensus claims (T2.3) list the topics they support.
    guideline_by_topic: dict[str, list[str]] = {}
    if GUIDELINE_CLAIMS.exists():
        for g in read_json(GUIDELINE_CLAIMS)["claims"]:
            for t in g["taxonomy_ids"]:
                guideline_by_topic.setdefault(t, []).append(g["claim_id"])
    criteria = read_json(CRITERIA)["criteria"]
    records = []
    for p in sorted(RECORDS_DIR.glob("*.json")):
        records.append(read_json(p))
    related: dict[str, list[str]] = {}
    for rec in records:
        for nd in rec.get("normalized_diagnoses", []):
            related.setdefault(nd["taxonomy_id"], []).append(f"case-{rec['ecg_id']}")
    criteria_by_topic: dict[str, list[str]] = {}
    criteria_claims: dict[str, list[str]] = {}
    for c in criteria:
        for tid in c["taxonomy_ids"]:
            criteria_by_topic.setdefault(tid, []).append(c["criterion_id"])
            criteria_claims.setdefault(tid, []).extend(c["claim_ids"])

    specs = {**SPECS, **section_specs({t["id"]: t["name_ru"] for t in taxonomy})}
    cards = []
    errors = []
    for item in taxonomy:
        tid = item["id"]
        spec = specs.get(tid)
        if not spec and guideline_by_topic.get(tid):
            errors.append(f"{tid}: guideline claims linked to a topic without a card specification")
        if spec:
            claim_ids = list(dict.fromkeys(spec["claims"]))
            for k in claim_ids:
                if k not in claims:
                    errors.append(f"{tid}: unknown claim {k}")
            # Collect claims from all structured blocks too.
            def block_claims(block):
                return list(block.get("claim_ids", [])) if block else []
            for b in [spec.get("definition"), spec.get("mechanism"), spec.get("clinical")] + spec.get("required", []) + spec.get("additional", []) + spec.get("algorithm", []) + spec.get("differential", []) + spec.get("mistakes", []) + spec.get("caveats", []):
                for k in block_claims(b):
                    if k not in claims:
                        errors.append(f"{tid}: unknown claim in block {k}")
                    if k not in claim_ids:
                        claim_ids.append(k)
            for k in guideline_by_topic.get(tid, []):
                if k not in claims:
                    errors.append(f"{tid}: unknown guideline claim {k}")
                elif k not in claim_ids:
                    claim_ids.append(k)
            source_ids = sorted({claims[k]["source_id"] for k in claim_ids if k in claims})
            own = own_claims(spec, guideline_by_topic.get(tid, []), criteria_claims.get(tid, []))
            all_criteria = sorted(criteria_by_topic.get(tid, []))
            card = {
                "id": tid,
                "taxonomy_id": tid,
                "taxonomy_number": item["taxonomy_number"],
                "kind": item["kind"],
                "section": item["section"],
                "section_title": item["section_title"],
                "subsection": item["subsection"],
                "name_ru": item["name_ru"],
                "name_en": item["name_en"],
                "synonyms": spec.get("synonyms", []),
                "definition": spec["definition"],
                "mechanism": spec.get("mechanism"),
                "mandatory_features": spec.get("required", []),
                "additional_features": spec.get("additional", []),
                "quantitative_criteria": all_criteria,
                "key_leads": spec.get("leads", []),
                "recognition_algorithm": spec.get("algorithm", []),
                "differential_diagnosis": spec.get("differential", []),
                "common_mistakes": spec.get("mistakes", []),
                "criteria_limitations": spec.get("caveats", []),
                "clinical_significance": spec.get("clinical"),
                "related_cases": sorted(related.get(tid, [])),
                "source_ids": source_ids,
                "claim_ids": sorted(claim_ids),
                "evidence_limitations": sorted(
                    {limit_ru(k) for k in claim_ids if k in own and k in claims and claims[k].get("applicability_limits")}
                ),
                "verification_status": "source_verified" if claim_ids else "source_linked",
                "expert_review_status": "not_expert_reviewed",
                "status_note": "Цитаты и контрольные суммы сверены автоматически. Врач карточку не проверял.",
            }
        else:
            card = {
                "id": tid,
                "taxonomy_id": tid,
                "taxonomy_number": item["taxonomy_number"],
                "kind": item["kind"],
                "section": item["section"],
                "section_title": item["section_title"],
                "subsection": item["subsection"],
                "name_ru": item["name_ru"],
                "name_en": item["name_en"],
                "synonyms": [],
                "definition": None,
                "mechanism": None,
                "mandatory_features": [],
                "additional_features": [],
                "quantitative_criteria": sorted(criteria_by_topic.get(tid, [])),
                "key_leads": [],
                "recognition_algorithm": [],
                "differential_diagnosis": [],
                "common_mistakes": [],
                "criteria_limitations": [
                    {
                        "text": "В загруженном наборе первоисточников не найдено достаточно подтверждённых данных для содержательной карточки; тема остаётся в списке без текста.",
                        "claim_ids": [],
                    }
                ],
                "clinical_significance": None,
                "related_cases": sorted(related.get(tid, [])),
                "source_ids": [],
                "claim_ids": [],
                "evidence_limitations": [],
                "verification_status": "draft",
                "expert_review_status": "not_expert_reviewed",
                "status_note": "Черновик: в репозитории пока нет проверенных утверждений по этой теме.",
            }
        cards.append(card)
    if errors:
        print("ERRORS:", errors, file=sys.stderr)
        return 1
    write_json(
        OUT,
        {
            "schema_version": "1.0.0",
            "note": "Knowledge cards are generated from taxonomy, curated claim-linked summaries, and criteria. Draft cards contain no invented medical prose. Source verification is automated; expert medical review is not claimed.",
            "card_count": len(cards),
            "verified_card_count": sum(1 for c in cards if c["verification_status"] != "draft"),
            "draft_card_count": sum(1 for c in cards if c["verification_status"] == "draft"),
            "cards": cards,
        },
    )
    print(f"Wrote {len(cards)} cards ({sum(1 for c in cards if c['verification_status'] != 'draft')} sourced, {sum(1 for c in cards if c['verification_status'] == 'draft')} draft)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
