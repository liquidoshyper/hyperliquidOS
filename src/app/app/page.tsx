import { redirect } from "next/navigation";

// The app is the Terminal now. Old links to /app keep working.
export default function AppPage() {
  redirect("/terminal");
}
