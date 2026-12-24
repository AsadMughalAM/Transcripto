"""Runs a worker as a child process of the API and restarts it if it dies."""
import logging
import subprocess
import sys
import threading

from .config import BACKEND_DIR

log = logging.getLogger("transcripto.supervisor")


class WorkerSupervisor:
    def __init__(self) -> None:
        self._stop = threading.Event()
        self._process: subprocess.Popen | None = None
        self._thread = threading.Thread(target=self._run, daemon=True)

    def start(self) -> None:
        self._thread.start()

    def _run(self) -> None:
        while not self._stop.is_set():
            self._process = subprocess.Popen(
                [sys.executable, "-m", "app.worker", "--child"],
                cwd=BACKEND_DIR,
                stdin=subprocess.PIPE,
            )
            while self._process.poll() is None and not self._stop.wait(0.5):
                pass
            if not self._stop.is_set():
                log.error("Worker exited (%s); restarting", self._process.returncode)
                self._stop.wait(3)

    def stop(self) -> None:
        self._stop.set()
        self._thread.join(timeout=5)
        if self._process and self._process.poll() is None:
            self._process.terminate()
            try:
                self._process.wait(10)
            except subprocess.TimeoutExpired:
                self._process.kill()
