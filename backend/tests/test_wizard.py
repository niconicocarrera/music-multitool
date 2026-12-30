"""The model step, with a pretend model. Whatever it replies, only what the person asked for may happen."""

import json

import pytest
from fastapi.testclient import TestClient
from test_library import Store

import main
from core import llm, wizard
from core.chunker import ENCODING
from db.client import get_db

PAGES = [{"start": 0, "pdf_page": 49, "printed": 47}, {"start": 10, "pdf_page": 50, "printed": 404}]


@pytest.fixture
def store(monkeypatch):
    monkeypatch.setenv("WIZARD_MODEL", "true")
    monkeypatch.setenv("OLLAMA_BASE_URL", "http://ollama")
    store = Store()
    store.tables["sources"] = [
        {"id": "bsp", "title": "BeatStepPro Manual", "gear_tags": ["Arturia"], "created_at": "2", "flagged": False},
        {"id": "sp", "title": "SP-404SX Manual", "gear_tags": ["Roland"], "created_at": "1", "flagged": False},
        {"id": "half", "title": "Half saved", "gear_tags": [], "created_at": "3", "flagged": True},
    ]
    store.tables["chunks"] = [{"source_id": "sp", "chunk_index": 0, "content": "Hold FUNC.\nPress it.", "pages": PAGES}]
    main.app.dependency_overrides[get_db] = lambda: store
    yield store
    main.app.dependency_overrides.clear()


@pytest.fixture
def say(store, monkeypatch):
    """Sends a message while the model replies with `reply`. `say.seen` holds what the model was told."""

    def send(message, reply, **more):
        def complete(choice, system, user, schema=None):
            send.seen = {"choice": choice, "system": system, "user": user, "schema": schema}
            if isinstance(reply, Exception):
                raise reply
            return reply if isinstance(reply, str) else json.dumps(reply)

        monkeypatch.setattr(llm, "complete", complete)
        body = {"message": message, "provider": "ollama", "model": "mistral:7b", **more}
        return TestClient(main.app, base_url="http://localhost:8000").post("/wizard/pick", json=body)

    return send


def picks(say, message, reply, **more):
    response = say(message, reply, **more)
    assert response.status_code == 200, response.text
    return response.json()


def test_the_model_is_told_the_state_and_never_the_text_of_a_manual(say, store):
    picks(say, "hm, the thing", {"action": "cannot"}, front="Ask", last_question="How do I change\nthe BPM?", open_manual="sp",
          open_page="page 30", transcode_from=["flac"], transcode_to="mp3")  # fmt: skip
    told = say.seen["system"]
    assert "Manuals loaded: M1 = SP-404SX Manual (Roland), M2 = BeatStepPro Manual (Arturia)\n" in told, "oldest first"
    assert "Front window: Ask. Last question: How do I change the BPM?\n" in told
    assert "Open page: M1 page 30. Transcode is set to: flac to mp3. Model connected: yes." in told
    assert "connect_model" not in told and "connect_model" not in json.dumps(say.seen["schema"]), "by rule only"
    for hidden in ("Hold FUNC", "Half saved", '"sp"', "= sp "):
        assert hidden not in told
    assert len(ENCODING.encode(told)) < 650
    assert say.seen["user"] == "hm, the thing"


def test_a_long_library_is_cut_to_what_the_message_names(say, store):
    store.tables["sources"] = [
        {"id": f"s{n}", "title": f"Synth{n:02} Manual", "gear_tags": [], "created_at": f"{n:02}", "flagged": False} for n in range(1, 31)
    ]
    done = picks(say, "tell me about synth07", {"action": "ask_manuals", "question": "about synth07", "manual": "M7"}, open_manual="s20")
    assert "Manuals loaded: M7 = Synth07 Manual, M20 = Synth20 Manual, and 28 more\n" in say.seen["system"]
    assert done == {"action": "ask_manuals", "question": "about synth07", "manual": "s7"}


@pytest.mark.parametrize("message, reply, done", [
    ("sync?", {"action": "ask_manuals", "question": "how do I sync", "manual": "m2"}, {"question": "how do I sync", "manual": "bsp"}),
    ("sync?", {"action": "ask_manuals", "manual": ""}, {"question": "sync?"}),
    ("sync?", 'Sure! {"action": "ask_manuals", "question": "sync"} Hope that helps', {"question": "sync"}),
    ("the sp one, 47", {"action": "open_page", "manual": "M1", "page": 47}, {"manual": "sp", "page": 47}),
    ("the next one of these", {"action": "open_page", "manual": "M1", "page": "Next"}, {"manual": "sp", "page": "next"}),
    ("got the mavis?", {"action": "show_library", "filter": "mavis", "extra": "x"}, {"filter": "mavis"}),
    ("mavis pdf", {"action": "add_manual", "name": "Moog Mavis"}, {"name": "Moog Mavis"}),
    ("delete M2", {"action": "remove_manual", "manual": "M2"}, {"manual": "bsp"}),
    ("my songs", {"action": "set_transcode", "from": "FLAC", "to": "mp3"}, {"from": "flac", "to": "mp3"}),
    ("fly me home", {"action": "cannot"}, {}),
])  # fmt: skip
def test_a_good_pick_runs_with_real_ids(say, message, reply, done):
    name = reply["action"] if isinstance(reply, dict) else "ask_manuals"
    assert picks(say, message, reply, open_manual="sp") == {"action": name, **done}


@pytest.mark.parametrize("message, reply, says", [
    ("sync", {"action": "ask_manuals", "question": "q", "manual": "M9"}, "Which manual"),
    ("sync", {"action": "ask_manuals", "question": "q", "manual": "M3"}, "Which manual"),  # the half saved one
    ("open the 404 manual", {"action": "open_page", "manual": "M1", "page": 12}, "Which page"),  # nobody typed 12
    ("open the 404 manual", {"action": "open_page", "manual": "M1", "page": 404}, "Which page"),  # a name, not a page
    ("page 999 of the 404 manual", {"action": "open_page", "manual": "M1", "page": 999}, "cannot find a page 999"),
    ("more", {"action": "open_page", "manual": "M1", "page": "next"}, "Which page"),
    ("next one of the beatstep", {"action": "open_page", "manual": "M2", "page": "next"}, "Which page"),  # it is not open
    ("page 47", {"action": "open_page", "page": 47}, "Which manual"),
    ("I am done with the beatstep manual", {"action": "remove_manual", "manual": "M2"}, "not sure"),
    ("delete it all", {"action": "remove_manual", "manual": "all"}, "Which manual"),
    ("make it better", {"action": "set_transcode", "from": "wav", "to": "mp3"}, "not sure"),
    ("convert my songs", {"action": "set_transcode", "from": "mp3", "to": "wav"}, "Which do you need"),
    ("use my key", {"action": "connect_model"}, "not sure"),
    ("sync", {"action": "delete_everything"}, "not sure"),
    ("sync", {"action": ["ask_manuals"]}, "not sure"),
    ("sync", {}, "not sure"),
])  # fmt: skip
def test_a_pick_that_fails_a_check_is_asked_back(say, message, reply, says):
    done = picks(say, message, reply, open_manual="sp")
    assert done["action"] == "ask_back" and says in done["question"]


@pytest.mark.parametrize("reply", ["I would search the manuals.", "{action: open_page}", "[1]", '{"action": "ask_man'])
def test_a_reply_that_cannot_be_read_becomes_a_search(say, reply):
    assert picks(say, "how do I sync", reply) == {"action": "ask_manuals", "question": "how do I sync"}


def test_no_reply_changes_anything_in_the_database(say, store):
    before = json.dumps(store.tables, sort_keys=True)
    for action in wizard.OFFERED:
        picks(say, "remove delete songs next 47", {"action": action, "manual": "M1", "page": 47, "from": "wav", "to": "mp3", "question": "q"})
    assert json.dumps(store.tables, sort_keys=True) == before


def test_it_never_uses_the_servers_own_key(say, monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "server-key")
    assert say("sync", {}, provider="").status_code == 400
    assert say("sync", {}, provider="anthropic", model="m").status_code == 400
    assert say("sync", {}, provider=None).status_code == 422
    assert not hasattr(say, "seen")


def test_it_is_off_until_it_is_turned_on(say, monkeypatch):
    client = TestClient(main.app, base_url="http://localhost:8000")
    assert client.get("/wizard").json() == {"actions": wizard.ACTIONS, "model_step": True}
    monkeypatch.delenv("WIZARD_MODEL")
    assert client.get("/wizard").json()["model_step"] is False
    assert say("sync", {"action": "cannot"}).status_code == 404 and not hasattr(say, "seen")


def test_a_model_that_fails_says_so(say):
    assert say("sync", llm.ModelError(502, "Ollama could not be reached.")).status_code == 502
