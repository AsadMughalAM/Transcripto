import json
import time

import pytest

from app.config import get_settings
from app.services import storage

from .conftest import FakeEngine


def error_code(response) -> str:
    return response.json()["error"]["code"]


def raw(client, filename: str, content: bytes):
    return client.post("/api/jobs", params={"filename": filename}, content=content)


def test_video_job_end_to_end(client, upload, run_worker):
    created = upload("clip.mp4")
    assert created.status_code == 201
    job = created.json()
    assert (job["status"], job["media_type"], job["preview_status"]) == ("queued", "video", "ready")

    run_worker(FakeEngine())
    job = client.get(f"/api/jobs/{job['id']}").json()
    assert job["status"] == "completed" and job["progress"] == 1
    assert job["language"] == {"code": "ur", "name": "Urdu", "confidence": 0.9}
    assert job["duration"] == pytest.approx(3, abs=0.1)
    # The working audio is removed; the original stays for playback.
    assert [p.name for p in storage.job_dir(job["id"]).iterdir()] == ["source.mp4"]


def test_edits_are_used_in_every_export(client, upload, run_worker):
    job_id = upload("tone.wav", "میری فائل.wav").json()["id"]
    run_worker(FakeEngine())
    edit = {"segments": [{"id": 0, "text": "ترمیم شدہ۔"}]}
    assert client.patch(f"/api/jobs/{job_id}/transcript", json=edit).status_code == 204
    out = {f: client.get(f"/api/jobs/{job_id}/export/{f}") for f in ("txt", "srt", "vtt", "json")}
    for response in out.values():
        assert "ترمیم شدہ۔" in response.content.decode("utf-8")
        assert "filename*=UTF-8''%D9%85" in response.headers["content-disposition"]
    assert out["srt"].text.startswith("1\n00:00:00,000 --> 00:00:01,000\n")
    assert out["vtt"].text.startswith("WEBVTT\n\n00:00:00.000 --> 00:00:01.000\n")
    assert "&amp; &lt;b&gt;" in out["vtt"].text
    body = json.loads(out["json"].text)
    assert [s["edited"] for s in body["segments"]] == [True, False]
    assert client.get(f"/api/jobs/{job_id}/export/exe").status_code == 422


@pytest.mark.parametrize(
    ("filename", "content", "code"),
    [
        ("notes.exe", b"MZ", "unsupported_type"),
        ("noextension", b"x", "unsupported_type"),
        ("empty.mp3", b"", "invalid_media"),
        ("garbage.mp3", bytes(range(256)) * 20, "invalid_media"),
        ("playlist.mp4", b"#EXTM3U\n#EXTINF:1,\nfile:///etc/passwd\n", "invalid_media"),
        ("concat.mp4", b"ffconcat version 1.0\nfile '/etc/passwd'\n", "invalid_media"),
        ("big.mp3", b"\0" * (2 * 1024 * 1024 + 1), "too_large"),
    ],
)
def test_bad_uploads_are_rejected_and_leave_nothing_behind(client, filename, content, code):
    before = set(get_settings().jobs_dir.iterdir())
    response = raw(client, filename, content)
    assert response.status_code >= 400 and error_code(response) == code
    assert set(get_settings().jobs_dir.iterdir()) == before


def test_video_without_audio_and_overlong_files_are_rejected(upload):
    assert error_code(upload("mute.mp4")) == "no_audio"
    assert error_code(upload("long.mp3")) == "too_long"


def test_size_limit_applies_without_content_length(client):
    chunks = (b"\0" * 65536 for _ in range(40))
    response = client.post("/api/jobs", params={"filename": "a.mp3"}, content=chunks)
    assert error_code(response) == "too_large"


def test_path_traversal_is_not_possible(client, upload):
    job = upload("tone.wav", "../../../evil.wav").json()
    assert job["filename"] == "evil.wav"
    assert (storage.job_dir(job["id"]) / "source.wav").exists()
    for bad in ("..%2F..%2Ftranscripto.db", "not-a-job", "A" * 32):
        assert client.get(f"/api/jobs/{bad}/media").status_code == 404


def test_transient_failure_retries_and_recovers(client, upload, run_worker):
    job_id = upload("tone.wav").json()["id"]
    run_worker(FakeEngine(failures=2))
    job = client.get(f"/api/jobs/{job_id}").json()
    assert (job["status"], job["attempts"]) == ("completed", 3)


def test_permanent_failure_hides_details_and_can_be_retried(client, upload, run_worker):
    job_id = upload("tone.wav").json()["id"]
    run_worker(FakeEngine(failures=99))
    job = client.get(f"/api/jobs/{job_id}").json()
    assert (job["status"], job["attempts"]) == ("failed", 3)
    assert "secret" not in job["error"]

    engine = FakeEngine()
    assert client.post(f"/api/jobs/{job_id}/retry", json={"language": "hi"}).status_code == 202
    run_worker(engine)
    job = client.get(f"/api/jobs/{job_id}").json()
    assert job["status"] == "completed" and job["language_forced"]
    assert engine.calls[0][1] == "hi"
    bad = client.post(f"/api/jobs/{job_id}/retry", json={"language": "xx"})
    assert error_code(bad) == "unsupported_language"


def test_resumes_from_checkpoint(client, upload, run_worker):
    job_id = upload("tone.wav").json()["id"]
    db = client.app.state.jobs.db
    db.add_segment(job_id, 0, 0.0, 1.0, "kept")
    db.add_segment(job_id, 1, 2.0, 2.5, "unfinished chunk")
    db.update_job(job_id, resume_offset=1.5, language="ur")
    run_worker(FakeEngine())
    segments = client.get(f"/api/jobs/{job_id}/transcript").json()["segments"]
    assert [s["start"] for s in segments] == [0.0, 1.5, 2.5]
    assert segments[0]["text"] == "kept"


def test_crashed_worker_job_is_requeued_then_given_up(client, upload):
    job_id = upload("tone.wav").json()["id"]
    db = client.app.state.jobs.db
    assert db.claim_job("dead", 3) == job_id
    db.requeue_stale(60, 3)
    assert db.get_job(job_id)["status"] == "detecting_language"  # still fresh
    db.update_job(job_id, heartbeat=time.time() - 120)
    db.requeue_stale(60, 3)
    assert db.get_job(job_id)["status"] == "queued"
    db.update_job(job_id, status="transcribing", attempts=3)
    db.requeue_stale(60, 3)
    assert db.get_job(job_id)["status"] == "failed"
    client.delete(f"/api/jobs/{job_id}")


def test_delete_while_running_stops_the_job(client, upload, run_worker):
    job_id = upload("tone.wav").json()["id"]
    run_worker(FakeEngine(on_segment=lambda: client.delete(f"/api/jobs/{job_id}")))
    assert client.get(f"/api/jobs/{job_id}").status_code == 404
    assert not storage.job_dir(job_id).exists()
    assert job_id not in client.app.state.jobs.db.job_ids()


def test_preview_is_built_for_formats_browsers_cannot_play(client, upload, run_worker):
    job = upload("clip.avi").json()
    assert job["preview_status"] == "pending"
    assert error_code(client.get(f"/api/jobs/{job['id']}/media")) == "not_ready"
    run_worker(FakeEngine())
    response = client.get(f"/api/jobs/{job['id']}/media", headers={"Range": "bytes=0-99"})
    assert response.status_code == 206 and response.headers["content-type"] == "video/mp4"
    assert (storage.job_dir(job["id"]) / "source.avi").exists()


def test_expired_media_is_removed_but_transcript_stays(client, upload, run_worker):
    job_id = upload("tone.wav").json()["id"]
    run_worker(FakeEngine())
    service = client.app.state.jobs
    service.db.update_job(job_id, created_at=time.time() - 2 * 86400)
    service.sweep()
    assert not storage.job_dir(job_id).exists()
    job = client.get(f"/api/jobs/{job_id}").json()
    assert (job["media_available"], job["preview_status"]) == (False, "unavailable")
    assert client.get(f"/api/jobs/{job_id}/export/txt").status_code == 200
    assert client.get(f"/api/jobs/{job_id}/media").status_code == 410
    service.db.update_job(job_id, created_at=time.time() - 31 * 86400)
    service.sweep()
    assert client.get(f"/api/jobs/{job_id}").status_code == 404
