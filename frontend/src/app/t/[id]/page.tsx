import type { Metadata } from "next";
import { Fade } from "@/components/fade";
import { JobView } from "@/components/job-view";

export const metadata: Metadata = { title: "Transcript" };

export default async function TranscriptPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Fade>
      <JobView key={id} id={id} />
    </Fade>
  );
}
