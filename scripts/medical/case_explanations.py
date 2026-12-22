"""Explanations of case tasks and rationales of their options (task T2.5, plan section 8, CHK-CASE-04).

Texts are assembled from two kinds of fragments only:
- claim-linked fragments: distinguishing marks and features of a topic (knowledge cards), beat types and
  measurement rules (medical/cases/explanations/*.json);
- facts of the record: dataset labels, beat counts and reference measurements.
A wrong option is explained by what would distinguish that topic. The text states only that the label is
absent; it never claims that the sign itself is absent from the tracing.
"""
from __future__ import annotations

from pathlib import Path
from typing import Any

from common import MEDICAL, read_json

EXPLANATIONS = MEDICAL / "cases" / "explanations"
CARD_SECTIONS = MEDICAL / "knowledge" / "card_sections.json"
MIN_EXPLANATION_CHARS = 200

# Who made the label: «врач» only where the dataset documentation says so (medical/datasets/registry.json).
LABEL_BASIS = {
    "ptb-xl": "По метке врача из набора данных",
    "ludb": "По метке врача из набора данных",
    "chapman": "По метке врача из набора данных",
    "mit-bih-arrhythmia": "По разметке кардиологов из набора данных",
    "vfdb": "По разметке ритма в наборе данных",
    "ecg-fragment-dangerous-arrhythmia": "По метке набора данных",
}


def ru_number(value: float, digits: int = 0) -> str:
    """Russian number: decimal comma, no trailing zeros."""
    text = f"{value:.{digits}f}"
    if "." in text:
        text = text.rstrip("0").rstrip(".")
    return text.replace(".", ",").replace("-", "−")


def lower_first(text: str) -> str:
    """Sentence continued after a colon; abbreviations and wave names (QRS, P, ST) keep their capitals."""
    return text[0].lower() + text[1:] if text[1:2].islower() else text


def _unique(claims: list[str]) -> list[str]:
    return list(dict.fromkeys(claims))


class ExplanationBuilder:
    def __init__(
        self,
        topic_names: dict[str, str],
        cards: dict[str, dict[str, Any]],
        beat_names: dict[str, str],
        sources_dir: Path = EXPLANATIONS,
        card_sections: Path = CARD_SECTIONS,
    ):
        self.names = topic_names
        self.beat_names = beat_names
        self.cards = cards
        self.marks = {c["taxonomy_id"]: c["distinguishing_mark"] for c in read_json(card_sections)["cards"]}
        self.features = {t: cards[t]["mandatory_features"] for t in self.marks}
        for x in read_json(sources_dir / "extension_topics.json")["topics"]:
            self.marks[x["taxonomy_id"]] = x["distinguishing_mark"]
            self.features[x["taxonomy_id"]] = x["features"]
        self.beats = {x["symbol"]: x for x in read_json(sources_dir / "beat_symbols.json")["symbols"]}
        self.fields = {x["field"]: x for x in read_json(sources_dir / "measurements.json")["fields"]}

    # --- options -------------------------------------------------------------------------------

    def correct_option(self, dataset_id: str, topic: str) -> dict[str, Any]:
        blocks = self.features[topic][:3]
        return {
            "text": f"{LABEL_BASIS[dataset_id]} эта находка есть. Признаки: " + lower_first(" ".join(b["text"] for b in blocks)),
            "claim_ids": _unique([c for b in blocks for c in b["claim_ids"]]),
        }

    def wrong_option(self, topic: str) -> dict[str, Any]:
        mark = self.marks[topic]
        return {
            "text": f"В метках этой записи такой находки нет. Отличительный признак: {mark['text']}.",
            "claim_ids": list(mark["claim_ids"]),
        }

    def null_option(self, dataset_id: str, correct: list[str], wrong: list[str]) -> dict[str, Any]:
        """The «no findings in this group» option: right when the group has no labelled finding."""
        topics = correct or wrong
        claims = _unique([c for t in topics for c in self.marks[t]["claim_ids"]])
        listed = "; ".join(f"«{self.names[t]}» ({self.marks[t]['text']})" for t in topics)
        if correct:
            text = f"{LABEL_BASIS[dataset_id]} в этой группе есть находки: {listed}."
        else:
            text = f"В метках этой записи нет ни одной находки этой группы. Здесь не отмечены: {listed}."
        return {"text": text, "claim_ids": claims}

    def topic_options(self, dataset_id: str, options: list[dict[str, Any]], correct: list[str], null_id: str) -> list[dict[str, Any]]:
        wrong = [o["id"] for o in options if o["id"] != null_id and o["id"] not in correct]
        out = []
        for o in options:
            if o["id"] == null_id:
                rationale = self.null_option(dataset_id, correct, wrong)
            elif o["id"] in correct:
                rationale = self.correct_option(dataset_id, o["id"])
            else:
                rationale = self.wrong_option(o["id"])
            out.append({**o, "rationale": rationale})
        return out

    def beat_option(self, symbol: str, count: int) -> dict[str, Any]:
        beat = self.beats[symbol]
        start = f"В разметке записи таких комплексов: {count}." if count else "В разметке этой записи таких комплексов нет."
        return {"text": f"{start} Отличительный признак: {beat['text']}.", "claim_ids": list(beat["claim_ids"])}

    # --- task explanations -----------------------------------------------------------------------

    def measured_facts(self, measurements: dict[str, Any]) -> str:
        """Reference measurements of the record as one sentence, empty when the dataset has no manual annotation."""
        parts = []
        rate = measurements.get("heart_rate")
        if rate:
            parts.append(f"средняя ЧСС {ru_number(rate['value_bpm'])} в мин")
        values = (measurements.get("recommended") or {}).get("values", {})
        for field, label in (("pr_ms", "PR"), ("qrs_ms", "QRS"), ("qt_ms", "QT")):
            if values.get(field) is not None:
                parts.append(f"{label} {ru_number(values[field])} мс")
        if not parts:
            return ""
        lead = str((rate or {}).get("lead") or measurements["recommended"]["lead"])
        source = f"По ручной разметке отведения {lead.upper() if lead.islower() else lead}"
        if measurements["dataset_id"] == "mit-bih-arrhythmia":
            source = f"По разметке комплексов на 10 секундах вокруг отмеченного места (отведение {lead})"
        return f"{source}: {', '.join(parts)}."

    def diagnosis(self, dataset_id: str, correct: list[str], measurements: dict[str, Any]) -> str:
        """What the labels say and which sign to look for; one or two findings are explained in detail."""
        sentences = [f"{LABEL_BASIS[dataset_id]} на записи есть:"]
        detailed = len(correct) <= 2
        for t in correct:
            if detailed:
                sentences.append(f"«{self.names[t]}». " + " ".join(b["text"] for b in self.features[t][:3]))
            else:
                sentences.append(f"«{self.names[t]}» — {self.marks[t]['text']}" + (";" if t != correct[-1] else "."))
        facts = self.measured_facts(measurements)
        if facts:
            sentences.append(facts)
        # Short explanations also warn about the typical mistake and give the recognition steps of the card.
        if detailed:
            extra = ["Типичная ошибка: " + lower_first(b["text"]) for t in correct for b in self.cards[t]["common_mistakes"]]
            extra += [b["text"] for t in correct for b in self.cards[t]["recognition_algorithm"]]
            for index, text in enumerate(extra):
                if index > 0 and len(" ".join(sentences)) >= MIN_EXPLANATION_CHARS:
                    break
                sentences.append(text)
        return " ".join(sentences)

    def beats_explanation(self, counts: dict[str, int]) -> str:
        listed = "; ".join(f"{s} — {self.beat_names[s]}, {counts[s]}: {self.beats[s]['text']}" for s in sorted(counts))
        return (
            f"В исходной разметке записи отмечены комплексы: {listed}. "
            "Тип каждого комплекса проверили кардиологи. Общего диагноза такая разметка не даёт."
        )

    def numeric(self, field: str, label: str, value: float, tolerance: float, where: str, origin: str) -> str:
        rule = self.fields[field]
        rate = f" Здесь это соответствует {ru_number(60000.0 / value)} в мин (60 000 / RR)." if field == "rr_ms" else ""
        return (
            f"Эталон {label} = {ru_number(value, 1)} мс ({where}): {origin}. "
            f"{rule['how']['text']} {rule['reference_range']['text']}{rate} "
            f"Допуск ±{ru_number(tolerance)} мс учитывает точность разметки и отметки на экране."
        )

    def numeric_claims(self, field: str) -> list[str]:
        rule = self.fields[field]
        return _unique(rule["how"]["claim_ids"] + rule["reference_range"]["claim_ids"])
