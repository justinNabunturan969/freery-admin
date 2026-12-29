import { GpsTestPageContent } from "@/components/gps/GpsTestPageContent";

export const dynamic = "force-dynamic";

export default function GpsTestPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return <GpsTestPageContent searchParams={searchParams} />;
}
