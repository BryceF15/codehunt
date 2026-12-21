import datetime as dt, sys, os
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
import codehunt as ch
from fixtures import FEED, REDDIT

TODAY = dt.date(2026, 12, 20)

def ranked():
    ms = ch.feed_mentions(FEED, TODAY) + ch.extract({"url": "https://www.reddit.com/r/x/1", "markdown": REDDIT}, "Allbirds", TODAY)
    return {r["code"]: r for r in ch.score(ch.aggregate(ms), "Allbirds", None, "allbirds.com", TODAY)}

def test_extraction_filters_noise():
    codes = {m["code"] for m in ch.extract({"url": "https://reddit.com/a", "markdown": REDDIT}, "Allbirds", TODAY)}
    assert {"DEAL16", "SUMMER20", "FLOCK25", "SUNTASHA"} <= codes
    assert not codes & {"ABC123XYZ", "1080P", "4K", "ANYONE", "SUNTASHASUNTASHA", "ALLBIRDS"}

def test_ranking():
    r = ranked()
    assert "STAFF40XY" not in r                       # employee code dropped
    assert "expired" in " ".join(r["FLOCK25"]["flags"])
    assert r["1DESC9V7CBR6"]["confidence"] > 85        # honey: verified, worked 3 days ago
    assert r["DEAL16"]["sources"] == 2 and r["DEAL16"]["confidence"] > r["WELCOME10"]["confidence"]
    assert r["SUMMER20"]["confidence"] < 30
    assert r["FLOCK25"]["confidence"] < 20

def test_dates():
    got = list(ch.parse_dates("posted 3 days ago, expires Dec 31, 2026", TODAY))
    assert got == [(dt.date(2026, 12, 17), False), (dt.date(2026, 12, 31), True)]

def test_learning(tmp_path):
    db = ch.DB(str(tmp_path / "t.db"))
    ms = ch.extract({"url": "https://www.reddit.com/r/x/1", "markdown": REDDIT}, "Allbirds", TODAY)
    db.save_candidates("Allbirds", ch.score(ch.aggregate(ms), "Allbirds", db, None, TODAY))
    for _ in range(3): db.report("Allbirds", "SUMMER20", "failed")
    assert db.reliability()["reddit.com"] < 1.0
    r = {x["code"]: x for x in ch.score(ch.aggregate(ms), "Allbirds", db, None, TODAY)}
    assert "you-reported-failed" in r["SUMMER20"]["flags"]
