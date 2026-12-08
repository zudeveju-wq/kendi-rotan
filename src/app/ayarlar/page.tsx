import { headers } from "next/headers";
import { Faz3Dashboard } from "@/components/dashboard/Faz3Dashboard";
import { isKendiRotanAndroidUserAgent } from "@/components/dashboard/androidAppUa";

export default async function AyarlarPage() {
  const headerStore = await headers();
  const isAndroidApp = isKendiRotanAndroidUserAgent(headerStore.get("user-agent"));

  return <Faz3Dashboard isAndroidApp={isAndroidApp} initialTab="araclar" />;
}
