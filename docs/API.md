# API reference

Base URL: `http://localhost:8000/api`. Interactive docs are at <http://localhost:8000/docs>.

There are no accounts. A job id is a random 128-bit value, and anyone who has it can open, edit or
delete that transcript. No endpoint lists jobs.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Liveness check |
| `GET` | `/config` | Limits, accepted extensions, supported languages |
| `POST` | `/jobs?filename=talk.mp4` | Upload a file and queue it. Returns `201` and the job |
| `GET` | `/jobs/{id}` | Status, progress, detected language |
| `POST` | `/jobs/{id}/retry` | Run a finished job again. Body: `{"language": "ur"}`, or `{}` to detect |
| `DELETE` | `/jobs/{id}` | Delete the media and transcript, stopping the job if it is running |
| `GET` | `/jobs/{id}/transcript?after=-1` | Segments so far, and their paragraph grouping |
| `PATCH` | `/jobs/{id}/transcript` | Save edits. Body: `{"segments": [{"id": 0, "text": "..."}]}` |
| `GET` | `/jobs/{id}/export/{format}` | Download `txt`, `srt`, `vtt` or `json`, including edits |
| `GET` | `/jobs/{id}/media` | Media for playback. Supports range requests |

## Uploading

Send the file as the raw request body, not as a multipart form. This lets the server write it
straight to disk and stop as soon as it passes the size limit.

```bash
curl -X POST --data-binary @talk.mp4 -H "Content-Type: application/octet-stream" \
  "http://localhost:8000/api/jobs?filename=talk.mp4"
```

For files too big for curl to hold in memory, use `-T talk.mp4` in place of `--data-binary @talk.mp4`.

## Following a job

Poll `GET /jobs/{id}` until `status` is `completed` or `failed`.

`queued` → `extracting_audio` (video) → `detecting_language` → `transcribing` → `finalizing` → `completed`

Useful fields:

- `progress`: 0 to 1 for the whole job.
- `language`: `code`, `name` and `confidence`. Confidence is null when the language was set by hand
  or the OpenAI provider is used.
- `language_candidates`: the most likely languages, best first.
- `multilingual`: true when different parts of the file are confidently in different languages.
- `preview_status`: `pending` while a browser-playable copy of an MKV, AVI or similar file is made.
- `warning`: set when part of a damaged file could not be read.

While a job is `transcribing`, `GET /jobs/{id}/transcript?after=<last id>` returns only the new
segments.

## Errors

```json
{ "error": { "code": "no_audio", "message": "This video has no audio track to transcribe." } }
```

| Status | Codes |
| --- | --- |
| 400 | `incomplete_upload`, `unsupported_language` |
| 404 | `not_found` |
| 409 | `conflict` (still processing), `not_ready` (preview) |
| 410 | `media_expired` |
| 413 | `too_large` |
| 415 | `unsupported_type` |
| 422 | `invalid_media`, `no_audio`, `too_long`. Malformed requests use FastAPI's own format |
| 503 | `busy` |
| 507 | `no_space` |
