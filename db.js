import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), "data.json");

const defaults = {
  graduate: { name: "", school: "", degree: "", year: "", message: "" },
  photos: [],
  documentary: { videoUrl: "", posterUrl: "", title: "", tagline: "", chapters: [] },
  wishes: [],
};

export const read = () =>
  fs.existsSync(FILE)
    ? { ...defaults, ...JSON.parse(fs.readFileSync(FILE, "utf8")) }
    : structuredClone(defaults);

export const write = (d) => {
  fs.writeFileSync(FILE + ".tmp", JSON.stringify(d, null, 2));
  fs.renameSync(FILE + ".tmp", FILE);
};