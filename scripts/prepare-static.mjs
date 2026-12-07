// Prepares the source tree for a static GitHub Pages build (CI only: it changes files in place).
//   NEXT_PUBLIC_STATIC=1 node scripts/prepare-static.mjs && next build
// - API routes need a server: moved to a private folder (src/app/_api) so Next skips them.
// - "/" normally reads data/event.json on the server: replaced by the office version.
import { existsSync, renameSync, writeFileSync } from "node:fs";

if (!process.env.CI && !process.argv.includes("--force")) {
  console.error("prepare-static changes files in place; run it in CI or pass --force.");
  process.exit(1);
}
if (existsSync("src/app/api")) renameSync("src/app/api", "src/app/_api");
writeFileSync(
  "src/app/page.tsx",
  `import Office from "@/components/Office";\n\nexport default function Page() {\n  return <Office theme="office" />;\n}\n`,
);
console.log("static build prepared");
