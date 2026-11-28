import { readFileSync } from "node:fs";
import { runSql } from "./psql.mjs";

runSql(readFileSync(new URL("./event-prerequisites.test.sql", import.meta.url), "utf8"));
console.log("PASS event-prerequisites.test.sql");
