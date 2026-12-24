# Transcripto AI

Upload audio or video and get a transcript in the language that was spoken. The language is detected
automatically and nothing is translated. You can edit the transcript, jump to any line in the video,
and download it as TXT, SRT, VTT or JSON.

Transcription runs on your own machine with [faster-whisper](https://github.com/SYSTRAN/faster-whisper).

## Run it locally

You need Python 3.10+, Node.js 22+ and [FFmpeg](https://ffmpeg.org/download.html) (`ffmpeg` and
`ffprobe` on your PATH).

**Backend** (terminal 1)

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate            # macOS or Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --port 8000
```

**Frontend** (terminal 2)

```bash
cd frontend
npm install
npm run dev
```

Open <http://localhost:3000>. The first transcription downloads the model (about 1.6 GB), so it stays
on "Detecting language" until that finishes.

Defaults work without any configuration. To change them, copy `backend/.env.example` to
`backend/.env` and `frontend/.env.example` to `frontend/.env.local`.

### Docker

```bash
docker compose up --build
```

## Deploying to Vercel for free

One Vercel project serves the site and the API (`vercel.json`). It needs three free services:

| Service | Used for | Free plan, as published in December 2026 |
| --- | --- | --- |
| Vercel Hobby | Site, API, media storage (Blob) | Personal, non-commercial use. 1 GB of storage and 10 GB of transfer a month |
| Neon | Postgres database | 1 GB |
| Groq | Speech to text | About 30 minutes of audio per hour and 2 hours per day |

1. Create a key at <https://console.groq.com>.
2. In Vercel choose **Add New > Project** and import this repository. Keep the root directory as it is.
3. In the project's **Storage** tab create a **Blob** store with **Private** access, and tick **Add a
   read-write token env var to this connection**. Then create a **Neon** database there. Both add their
   own environment variables.
4. Under **Settings > Environment Variables** add `OPENAI_API_KEY` with the Groq key.
5. Redeploy, so the new values are used.

How it differs from running it yourself:

- The browser uploads straight to Blob, because Vercel functions accept only small requests.
- There is no permanent worker. The open page starts the job, and each request works for up to 5
  minutes. If one is cut off, the next continues from the last finished piece.
- Files are limited to 50 MB and 30 minutes. `MAX_UPLOAD_MB` and `MAX_DURATION_MINUTES` change that.
- **There is no password.** Anyone with the address can use up your free limits.
- Vercel Services and its container runtime are in beta.

## Speed: this machine or a hosted service

Without an NVIDIA GPU, `large-v3-turbo` runs at about the speed of the recording, so 10 minutes of
audio takes 10 minutes or more. On an Intel Iris Xe GPU through OpenVINO it reached 3x with the same
accuracy, which was not enough to justify a second engine.

A hosted service is much faster. On Vercel it is already set up. Elsewhere, for
Groq, put this in `backend/.env`:

```
TRANSCRIPTION_PROVIDER=openai
OPENAI_API_KEY=your-groq-key
OPENAI_BASE_URL=https://api.groq.com/openai/v1
OPENAI_MODEL=whisper-large-v3-turbo
```

The audio is then sent to that company, and its prices and limits apply. If a limit is reached, jobs
wait up to a minute at a time and then fail with a message. A recording that changes language partway
is transcribed as one language, because these services give no language confidence.

## Choosing a model

`WHISPER_MODEL` is the main trade-off between speed and accuracy. Measured on a laptop CPU (Intel
i5-1135G7, no GPU) with about 80 seconds of human speech per language:

| Model | English word errors | Urdu word errors | Urdu detected as | Speed, English / Urdu |
| --- | --- | --- | --- | --- |
| `large-v3-turbo` (default) | 6% | 22% | Urdu (98%) | 1.1x / 0.9x real time |
| `small` | 9% | Unusable | Hindi | 3.7x / 0.4x real time |

Speed excludes language detection, which adds roughly 10 to 15 seconds per sample taken (up to 3
samples for files under 10 minutes, 5 for longer ones). These are small samples, so treat them as a
guide. Use `small` only for English or similar languages when speed matters. An NVIDIA GPU is used
automatically when present.

### Why faster-whisper

| Option | Assessment |
| --- | --- |
| **faster-whisper** (chosen) | No per-minute cost, media stays on your server, returns timestamps and language confidence, runs on CPU or GPU. You provide the hardware. |
| OpenAI Whisper API | Nothing to host, but charges per minute, sends audio to a third party and gives no language confidence. Available with `TRANSCRIPTION_PROVIDER=openai`, also for services that copy its API. |
| Whisper on ONNX Runtime | Portable, but voice detection, long-audio handling and decoding fallbacks would have to be built by hand. |

## How it works

```
Browser (Next.js) ──upload, poll──> API (FastAPI) ──> SQLite: jobs and segments
                                        │                      ▲
                                        └─ starts ──> Worker process: FFmpeg, then Whisper
```

- **The API never runs the model.** A separate worker process takes jobs from SQLite one at a time.
- **Memory stays bounded.** Uploads stream to disk, and audio is read in 5-minute pieces cut at quiet
  moments.
- **Failures recover.** Errors are retried up to 3 times. If the worker dies, it is restarted and the
  job resumes from its last finished piece.
- **Language is sampled in several places**, not only the intro. If samples confidently disagree, each
  part is transcribed in its own language.
- **MKV, AVI and other formats browsers can't play** get a separate preview copy. The original is not
  modified.

| Module in `backend/app/services` | Role |
| --- | --- |
| `upload_service` | Streams uploads to disk, enforces limits |
| `media_service` | Inspects files, runs FFmpeg, makes previews |
| `audio_extraction_service` | Extracts 16 kHz audio, reads it in pieces |
| `language_detection_service` | Picks the language from several samples |
| `transcription_service` | Whisper engines behind one interface |
| `export_service` | Paragraphs, TXT, SRT, VTT, JSON |
| `job_service` | Job lifecycle, retention and clean-up |

Endpoints are described in [docs/API.md](docs/API.md).

## Security and privacy

- Files are checked by extension and by content. FFmpeg may only open listed media formats from local
  disk, which blocks playlists disguised as videos.
- User-supplied names are never used as paths.
- Media is deleted after 24 hours and transcripts after 30 days. Deleting a transcript removes both
  immediately. Extracted audio is removed as soon as a job completes.
- **There are no user accounts.** Transcripts are protected only by unguessable links, and the "Recent"
  list lives in your browser. Vercel adds HTTPS but
  no password.

## Known limits

- Speech that mixes in English words can be mislabelled. When detection is under 90% sure, the app
  transcribes a short sample in each likely language and keeps the best fit, which adds up to a minute
  on a laptop CPU. **Change language** overrides the choice.
- Urdu and Hindi sound nearly identical. When detection is unsure, `PREFERRED_LANGUAGES` decides the
  script (Urdu by default).
- Mixed-language speech is recognised in blocks of up to 30 seconds. Switches within a sentence may
  come out in one language.
- Whisper usually leaves out sentence punctuation in Urdu. Prompting it for punctuation was tested and
  rejected, because it made the model skip speech. Paragraphs are split by pauses and length instead.
- Speakers are not labelled.
- SQLite and local files suit one server. For several, set `DATABASE_URL` to a Postgres database; media
  needs shared storage, as in the Vercel setup.

## Development

```bash
cd backend
pip install -r requirements-dev.txt
pytest            # needs FFmpeg; uses a stand-in for Whisper, so no model download
ruff check app tests

cd ../frontend
npm run lint
npm run build
```

To run workers separately from the API, set `EMBEDDED_WORKER=false` and start `python -m app.worker`.
Several can run at once if there is enough CPU or GPU memory.
