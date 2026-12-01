# Test di /audio: converte in MP3 un file già scaricato (ffmpeg locale, nessuna rete).
# Esegui dalla cartella del worker:
#   pip install -r requirements.txt httpx && python -m unittest -v test_audio
import os
import shutil
import subprocess
import tempfile
import unittest
import uuid
from pathlib import Path

os.environ.update(
    WORKER_API_KEY="test-key",
    WORKER_MODE="serve",
    DOWNLOAD_DIR=tempfile.mkdtemp(prefix="ytdlp-worker-audio-"),
    YTDLP_PROXY="",
    YTDLP_WARP="",
)
os.environ.pop("YTDLP_SERVICE_KEY", None)

from fastapi.testclient import TestClient  # noqa: E402

import app as worker  # noqa: E402

AUTH = {"authorization": "Bearer test-key"}


def _make_clip(path: Path, with_audio: bool = True) -> None:
    """Un mp4 di 2 s (video nero + un tono) generato da ffmpeg."""
    cmd = ["ffmpeg", "-nostdin", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=black:s=64x64:d=2"]
    if with_audio:
        cmd += ["-f", "lavfi", "-i", "sine=frequency=440:duration=2", "-c:a", "aac"]
    cmd += ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-shortest", str(path)]
    subprocess.run(cmd, check=True)


@unittest.skipUnless(shutil.which("ffmpeg"), "ffmpeg non installato")
class AudioTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        worker.DOWNLOAD_DIR.mkdir(parents=True, exist_ok=True)
        cls.client = TestClient(worker.app)

    def _clip(self, with_audio: bool = True) -> str:
        name = f"{uuid.uuid4().hex}.mp4"
        _make_clip(worker.DOWNLOAD_DIR / name, with_audio)
        return name

    def test_requires_auth(self):
        r = self.client.post("/audio", json={"file": self._clip()})
        self.assertEqual(r.status_code, 401)

    def test_converts_to_mp3_and_serves_signed_link(self):
        name = self._clip()
        r = self.client.post("/audio", json={"file": name}, headers=AUTH)
        self.assertEqual(r.status_code, 200, r.text)
        body = r.json()
        self.assertEqual(body["ext"], "mp3")
        self.assertEqual(body["file"], name.replace(".mp4", ".mp3"))
        self.assertGreater(body["filesize"], 1000)
        self.assertEqual(body["durationSeconds"], 2)
        self.assertIn("sig=", body["url"])
        # Il link firmato restituisce davvero l'mp3.
        path = body["url"].split("://", 1)[1].split("/", 1)[1]
        got = self.client.get("/" + path)
        self.assertEqual(got.status_code, 200)
        self.assertEqual(got.headers["content-type"], "audio/mpeg")
        self.assertTrue(got.content[:3] == b"ID3" or got.content[0] == 0xFF)
        # Seconda chiamata: idempotente, stesso file.
        again = self.client.post("/audio", json={"file": name}, headers=AUTH)
        self.assertEqual(again.json()["file"], body["file"])

    def _cover_info(self, mp3: Path) -> tuple[int, int, str] | None:
        """(larghezza, altezza, colore medio «r,g,b») della copertina incorporata, o None."""
        probe = subprocess.run(
            ["ffprobe", "-v", "error", "-select_streams", "v", "-show_entries",
             "stream=width,height:stream_disposition=attached_pic", "-of", "csv=p=0", str(mp3)],
            capture_output=True, text=True, check=True,
        ).stdout.strip()
        if not probe:
            return None
        width, height, attached = probe.split(",")[:3]
        self.assertEqual(attached, "1")
        pixel = subprocess.run(
            ["ffmpeg", "-nostdin", "-loglevel", "error", "-i", str(mp3), "-map", "0:v:0",
             "-vf", "scale=1:1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
            capture_output=True, check=True,
        ).stdout
        return int(width), int(height), ",".join(str(b) for b in pixel[:3])

    def test_cover_from_video_frame(self):
        name = self._clip()
        mp3 = self.client.post("/audio", json={"file": name}, headers=AUTH).json()
        self.assertTrue(mp3["cover"])
        info = self._cover_info(worker.DOWNLOAD_DIR / mp3["file"])
        self.assertIsNotNone(info)
        self.assertEqual(info[:2], (600, 600))  # quadrata

    def test_cover_prefers_downloaded_thumbnail_then_deletes_it(self):
        name = self._clip()  # video nero
        token = name.split(".")[0]
        thumb = worker.DOWNLOAD_DIR / f"{token}.jpg"
        subprocess.run(
            ["ffmpeg", "-nostdin", "-loglevel", "error", "-y", "-f", "lavfi", "-i",
             "color=c=red:s=1280x720:d=1", "-frames:v", "1", str(thumb)],
            check=True,
        )
        mp3 = self.client.post("/audio", json={"file": name}, headers=AUTH).json()
        self.assertTrue(mp3["cover"])
        width, height, rgb = self._cover_info(worker.DOWNLOAD_DIR / mp3["file"])
        self.assertEqual((width, height), (600, 600))
        r, g, b = (int(x) for x in rgb.split(","))
        self.assertGreater(r, 200)  # rossa: è la miniatura, non il fotogramma nero
        self.assertLess(g, 60)
        self.assertFalse(thumb.exists())
        self.assertFalse((worker.DOWNLOAD_DIR / f"{token}.cover.jpg").exists())

    def test_audio_only_source_has_no_cover(self):
        name = f"{uuid.uuid4().hex}.m4a"
        subprocess.run(
            ["ffmpeg", "-nostdin", "-loglevel", "error", "-y", "-f", "lavfi", "-i",
             "sine=frequency=440:duration=2", "-c:a", "aac", str(worker.DOWNLOAD_DIR / name)],
            check=True,
        )
        mp3 = self.client.post("/audio", json={"file": name}, headers=AUTH).json()
        self.assertFalse(mp3["cover"])
        self.assertIsNone(self._cover_info(worker.DOWNLOAD_DIR / mp3["file"]))

    def test_rejects_names_outside_download_dir(self):
        for bad in ("../etc/passwd", "x.mp4", "/tmp/a.mp4", f"{uuid.uuid4().hex}/x.mp4"):
            r = self.client.post("/audio", json={"file": bad}, headers=AUTH)
            self.assertEqual(r.status_code, 400, bad)

    def test_missing_file_is_404(self):
        r = self.client.post("/audio", json={"file": f"{uuid.uuid4().hex}.mp4"}, headers=AUTH)
        self.assertEqual(r.status_code, 404)

    def test_video_without_audio_is_422(self):
        r = self.client.post("/audio", json={"file": self._clip(with_audio=False)}, headers=AUTH)
        self.assertEqual(r.status_code, 422)
        self.assertEqual(list(worker.DOWNLOAD_DIR.glob("*.part.mp3")), [])

    def test_delete_removes_file_now_and_is_idempotent(self):
        name = self._clip()
        mp3 = self.client.post("/audio", json={"file": name}, headers=AUTH).json()["file"]
        self.assertEqual(self.client.delete(f"/file/{mp3}").status_code, 401)
        r = self.client.delete(f"/file/{mp3}", headers=AUTH)
        self.assertEqual(r.json(), {"deleted": 1})
        self.assertFalse((worker.DOWNLOAD_DIR / mp3).exists())
        # Il video di origine resta finché non lo si cancella a sua volta.
        self.assertTrue((worker.DOWNLOAD_DIR / name).exists())
        self.assertEqual(self.client.delete(f"/file/{name}", headers=AUTH).json(), {"deleted": 1})
        self.assertEqual(self.client.delete(f"/file/{name}", headers=AUTH).json(), {"deleted": 0})
        # Solo nomi generati dal worker: niente file dell'app né percorsi fuori dalla cartella.
        self.assertEqual(self.client.delete("/file/app.py", headers=AUTH).status_code, 400)
        self.assertIn(self.client.delete("/file/..%2Fapp.py", headers=AUTH).status_code, (400, 404))

    def test_extract_mode_refuses(self):
        old = worker.MODE
        worker.MODE = "extract"
        try:
            r = self.client.post("/audio", json={"file": self._clip()}, headers=AUTH)
            self.assertEqual(r.status_code, 409)
        finally:
            worker.MODE = old


if __name__ == "__main__":
    unittest.main()
