import { getUser } from "@/lib/get-user";
import { HomeActions } from "./HomeActions";
import { HomeBackground } from "@/components/ui/HomeBackground";

export default async function Home() {
  const user = await getUser();
  return (
    <>
      <HomeBackground />
      <div className="relative z-10 min-h-screen text-foreground flex flex-col">
        <HomeActions user={user} />
      </div>
    </>
  );
}
