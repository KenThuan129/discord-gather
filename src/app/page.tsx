import Office from "@/components/Office";
import { getEvent } from "@/lib/event/store";

export const dynamic = "force-dynamic";

/** "/" shows whichever version the ADMIN picked on /admin. */
export default async function Page() {
  const event = await getEvent();
  return <Office theme={event.mode} />;
}
