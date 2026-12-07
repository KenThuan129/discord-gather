// Xuất snapshot Discord ra file JSON (cần `npm run dev` hoặc `npm start` đang chạy).
// Dùng: npm run export:discord -- [url] [file]
import { writeFile } from "node:fs/promises";

const url = process.argv[2] ?? "http://localhost:3000/api/discord?refresh=1";
const out = process.argv[3] ?? "discord-snapshot.json";
const res = await fetch(url);
if (!res.ok) throw new Error(`HTTP ${res.status}`);
const data = await res.json();
await writeFile(out, JSON.stringify(data, null, 2));
console.log(`Đã ghi ${out}: ${data.categories.length} category, ${data.members.length} thành viên (nguồn: ${data.source})`);
