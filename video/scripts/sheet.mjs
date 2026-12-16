// A contact sheet of the frames from "render.mjs --at": out/sheet.jpg
import { readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ff, ROOT } from "./ff.mjs";
const dir = join(ROOT, "out", "frames");
const files = readdirSync(dir).filter((x) => x.endsWith(".jpg")).sort();
writeFileSync(join(dir, "list.txt"), files.map((x) => `file '${x}'\nduration 1`).join("\n"));
ff(["-f", "concat", "-i", join(dir, "list.txt"), "-vf", `scale=800:-1,tile=3x${Math.ceil(files.length / 3)}`, "-frames:v", "1", "-q:v", "3", join(ROOT, "out", "sheet.jpg")]);
