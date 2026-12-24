export type JobStatus =
  | "queued"
  | "extracting_audio"
  | "detecting_language"
  | "transcribing"
  | "finalizing"
  | "completed"
  | "failed";

export interface Language {
  code: string;
  name: string;
  confidence: number | null;
}

export interface Job {
  id: string;
  filename: string;
  media_type: "audio" | "video";
  format: string;
  size_bytes: number;
  duration: number | null;
  status: JobStatus;
  progress: number;
  processed_seconds: number;
  detail: string | null;
  error: string | null;
  warning: string | null;
  language: Language | null;
  language_candidates: Language[];
  multilingual: boolean;
  language_forced: boolean;
  model: string | null;
  attempts: number;
  segment_count: number;
  media_available: boolean;
  preview_status: "ready" | "pending" | "unavailable";
  needs_run: boolean;
  created_at: number;
  completed_at: number | null;
}

export interface Segment {
  id: number;
  start: number;
  end: number;
  text: string;
  edited: boolean;
}

export interface Transcript {
  segments: Segment[];
  paragraphs: number[][];
}

export interface AppConfig {
  direct_upload: boolean;
  max_upload_bytes: number;
  max_duration_seconds: number;
  audio_extensions: string[];
  video_extensions: string[];
  media_retention_hours: number;
  provider: string;
  model: string;
  languages: Language[];
}

export type ExportFormat = "txt" | "srt" | "vtt" | "json";

export const isActive = (job: Job) => job.status !== "completed" && job.status !== "failed";
