"""The flow used on hosts without a permanent disk or worker, such as Vercel."""
import shutil
import time
import uuid

import pytest

from app import worker as worker_module
from app.config import get_settings
from app.services import blob_store, storage

from .conftest import FakeEngine


@pytest.fixture
def blobs(monkeypatch, tmp_path):
    """Serverless mode, with a folder standing in for Vercel Blob."""
    monkeypatch.setattr(get_settings(), "serverless", True)

    def path(key):
        return tmp_path / key.replace("/", "_")

    def upload(source, key):
        shutil.copyfile(source, path(key))

    monkeypatch.setattr(blob_store, "upload", upload)
    monkeypatch.setattr(blob_store, "download", lambda key, to, limit: shutil.copyfile(path(key), to))
    monkeypatch.setattr(
        blob_store, "delete", lambda keys: [path(k).unlink(missing_ok=True) for k in keys]
    )
    return path


@pytest.fixture
def add(client, media, blobs):
    def send(name: str):
        job_id = uuid.uuid4().hex
        shutil.copyfile(media / name, blobs(f"{job_id}/source.{name.rsplit('.', 1)[1]}"))
        return client.post(f"/api/jobs/{job_id}/import", params={"filename": name})

    return send


def use(monkeypatch, engine):
    monkeypatch.setattr(worker_module, "get_engine", lambda: engine)


def test_import_run_preview_delete(client, add, blobs, monkeypatch):
    use(monkeypatch, FakeEngine(failures=1))  # also covers the retry within one request
    job = add("clip.avi").json()
    assert job["status"] == "queued" and job["needs_run"]
    storage.remove_local(storage.job_dir(job["id"]))  # the next request may reach another machine
    done = client.post(f"/api/jobs/{job['id']}/run").json()
    assert done["status"] == "completed" and done["segment_count"] == 2 and done["attempts"] == 2
    assert done["preview_status"] == "ready" and not done["needs_run"]
    assert blobs(f"{job['id']}/preview.mp4").exists()
    assert not storage.job_dir(job["id"]).exists()
    media = client.get(f"/api/jobs/{job['id']}/media", follow_redirects=False)
    assert media.headers["location"] == f"/storage/{job['id']}/preview.mp4"
    assert client.post(f"/api/jobs/{job['id']}/run").json()["attempts"] == 2  # nothing left to do
    assert client.delete(f"/api/jobs/{job['id']}").status_code == 204
    assert not blobs(f"{job['id']}/preview.mp4").exists()
    assert not blobs(f"{job['id']}/source.avi").exists()


def test_interrupted_run_is_offered_again(client, add, monkeypatch):
    engine = FakeEngine()
    use(monkeypatch, engine)
    job_id = add("tone.wav").json()["id"]
    db = client.app.state.jobs.db
    assert db.claim_job("lost", 3, job_id) == job_id and db.claim_job("other", 3, job_id) is None
    assert not client.get(f"/api/jobs/{job_id}").json()["needs_run"]
    db.update_job(job_id, heartbeat=time.time() - 3600)
    assert client.get(f"/api/jobs/{job_id}").json()["needs_run"]
    assert client.post(f"/api/jobs/{job_id}/run").json()["status"] == "completed"


def test_import_rejects_bad_uploads(client, add, media, blobs):
    ghost = client.post(f"/api/jobs/{uuid.uuid4().hex}/import", params={"filename": "a.mp3"})
    assert ghost.json()["error"]["code"] == "incomplete_upload"
    assert client.post("/api/jobs/nope/import", params={"filename": "a.mp3"}).status_code == 404
    assert add("mute.mp4").status_code == 422 and add("long.mp3").status_code == 422
    first = add("tone.wav").json()
    again = client.post(f"/api/jobs/{first['id']}/import", params={"filename": "tone.wav"})
    assert again.status_code == 201 and again.json()["id"] == first["id"]
