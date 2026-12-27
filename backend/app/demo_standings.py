"""Deterministic, visibly labelled Demo standings preview (12 fictional profiles).

Completely isolated from krikbuzz.users, real predictions, online presence, chat, and the
official GET /api/matches/{match_id}/leaderboard response. Zero emails, credentials, or stock photos.
"""
from __future__ import annotations

from typing import Any

# Each row: (id, name, initials, sample_results: tuple of (cycle, innings, over, bucket, actual_runs, status))
_SAMPLE_PROFILES: tuple[dict[str, Any], ...] = (
    {
        "id": "demo-fan-01",
        "name": "Ananya Kulkarni",
        "initials": "AK",
        "results": [
            (12, 1, 6, "6-10", 8, "scored", 10),
            (12, 1, 12, "11+", 14, "scored", 10),
            (12, 2, 4, "0-5", 4, "scored", 10),
            (12, 2, 9, "6-10", 11, "scored", 3),
            (13, 1, 3, "6-10", 9, "scored", 10),
            (13, 1, 8, "11+", 12, "scored", 10),
            (13, 2, 11, "0-5", 3, "scored", 10),
            (13, 2, 19, "6-10", None, "void", None),
        ],
    },
    {
        "id": "demo-fan-02",
        "name": "Raghavendra Joshi",
        "initials": "RJ",
        "results": [
            (12, 1, 5, "6-10", 7, "scored", 10),
            (12, 1, 14, "11+", 15, "scored", 10),
            (12, 2, 3, "6-10", 4, "scored", 3),
            (12, 2, 10, "6-10", 9, "scored", 10),
            (13, 1, 4, "0-5", 2, "scored", 10),
            (13, 1, 15, "11+", 13, "scored", 10),
            (13, 2, 8, "0-5", 11, "scored", 0),
        ],
    },
    {
        "id": "demo-fan-03",
        "name": "Meera Deshpande",
        "initials": "MD",
        "results": [
            (12, 1, 2, "0-5", 4, "scored", 10),
            (12, 1, 10, "6-10", 6, "scored", 10),
            (12, 2, 7, "11+", 8, "scored", 3),
            (12, 2, 15, "6-10", 10, "scored", 10),
            (13, 1, 6, "6-10", 12, "scored", 3),
            (13, 1, 13, "11+", 16, "scored", 10),
        ],
    },
    {
        "id": "demo-fan-04",
        "name": "Karanjit Gill",
        "initials": "KG",
        "results": [
            (12, 1, 7, "6-10", 9, "scored", 10),
            (12, 1, 16, "11+", 13, "scored", 10),
            (12, 2, 5, "6-10", 12, "scored", 3),
            (12, 2, 12, "0-5", 3, "scored", 10),
            (13, 1, 9, "6-10", 8, "scored", 10),
            (13, 2, 2, "0-5", 14, "scored", 0),
        ],
    },
    {
        "id": "demo-fan-05",
        "name": "Tanvi Gokhale",
        "initials": "TG",
        "results": [
            (12, 1, 4, "0-5", 5, "scored", 10),
            (12, 2, 6, "6-10", 8, "scored", 10),
            (12, 2, 14, "11+", 12, "scored", 10),
            (13, 1, 5, "6-10", 11, "scored", 3),
            (13, 1, 18, "11+", 15, "scored", 10),
        ],
    },
    {
        "id": "demo-fan-06",
        "name": "Siddhanth Nair",
        "initials": "SN",
        "results": [
            (12, 1, 8, "6-10", 7, "scored", 10),
            (12, 1, 17, "11+", 14, "scored", 10),
            (12, 2, 1, "0-5", 6, "scored", 3),
            (13, 1, 7, "6-10", 10, "scored", 10),
            (13, 2, 13, "6-10", 13, "scored", 3),
        ],
    },
    {
        "id": "demo-fan-07",
        "name": "Pooja Subramanian",
        "initials": "PS",
        "results": [
            (12, 1, 3, "6-10", 8, "scored", 10),
            (12, 2, 8, "11+", 9, "scored", 3),
            (13, 1, 10, "6-10", 7, "scored", 10),
            (13, 2, 4, "0-5", 4, "scored", 10),
            (13, 2, 16, "11+", 5, "scored", 0),
        ],
    },
    {
        "id": "demo-fan-08",
        "name": "Adarsh Chatterjee",
        "initials": "AC",
        "results": [
            (12, 1, 9, "6-10", 6, "scored", 10),
            (12, 2, 11, "6-10", 13, "scored", 3),
            (13, 1, 11, "11+", 14, "scored", 10),
            (13, 2, 6, "0-5", 2, "scored", 10),
        ],
    },
    {
        "id": "demo-fan-09",
        "name": "Neha Patwardhan",
        "initials": "NP",
        "results": [
            (12, 1, 11, "6-10", 10, "scored", 10),
            (12, 2, 13, "0-5", 8, "scored", 3),
            (13, 1, 12, "6-10", 9, "scored", 10),
            (13, 2, 14, "11+", 4, "scored", 0),
        ],
    },
    {
        "id": "demo-fan-10",
        "name": "Rohan Malhotra",
        "initials": "RM",
        "results": [
            (12, 1, 13, "11+", 12, "scored", 10),
            (12, 2, 16, "6-10", 13, "scored", 3),
            (13, 1, 14, "6-10", 6, "scored", 10),
            (13, 2, 9, "0-5", 12, "scored", 0),
        ],
    },
    {
        "id": "demo-fan-11",
        "name": "Ishita Banerjee",
        "initials": "IB",
        "results": [
            (12, 1, 15, "6-10", 11, "scored", 3),
            (12, 2, 17, "0-5", 3, "scored", 10),
            (13, 1, 16, "6-10", 7, "scored", 10),
            (13, 2, 12, "11+", 2, "scored", 0),
        ],
    },
    {
        "id": "demo-fan-12",
        "name": "Vivek Menon",
        "initials": "VM",
        "results": [
            (12, 1, 18, "11+", 8, "scored", 3),
            (12, 2, 18, "6-10", 10, "scored", 10),
            (13, 1, 19, "0-5", 14, "scored", 0),
            (13, 2, 17, "6-10", None, "void", None),
        ],
    },
)


def _compute_entry(profile: dict[str, Any], match_id: str) -> dict[str, Any]:
    results = profile["results"]
    scored = [r for r in results if r[5] == "scored"]
    voided = [r for r in results if r[5] == "void"]
    points = sum(int(r[6] or 0) for r in scored)
    exact = sum(1 for r in scored if int(r[6] or 0) == 10)
    correct = sum(1 for r in scored if int(r[6] or 0) > 0)
    accuracy = round(100.0 * correct / len(scored), 1) if scored else 0.0
    history = [
        {
            "cycle": r[0],
            "innings": r[1],
            "over": r[2],
            "bucket": r[3],
            "over_runs": r[4],
            "status": r[5],
            "points": r[6],
        }
        for r in results
    ]
    return {
        "user_id": profile["id"],
        "name": profile["name"],
        "initials": profile["initials"],
        "points": points,
        "predictions_total": len(results),
        "predictions_scored": len(scored),
        "predictions_void": len(voided),
        "exact": exact,
        "correct": correct,
        "accuracy": accuracy,
        "is_demo": True,
        "match_id": match_id,
        "history": history,
    }


def get_demo_standings(match_id: str = "demo") -> list[dict[str, Any]]:
    computed = [_compute_entry(p, match_id) for p in _SAMPLE_PROFILES]
    computed.sort(key=lambda x: (-x["points"], -x["exact"], x["user_id"]))
    out: list[dict[str, Any]] = []
    for idx, row in enumerate(computed):
        out.append({"rank": idx + 1, **row})
    return out


def get_demo_profile(user_id: str, match_id: str = "demo") -> dict[str, Any] | None:
    for row in get_demo_standings(match_id):
        if row["user_id"] == user_id:
            return row
    return None
