// A minimal D1-shaped adapter over node:sqlite so the Worker runs unchanged in tests.
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";

const schema = readFileSync(new URL("../schema.sql", import.meta.url), "utf8");

export function makeD1() {
  const db = new DatabaseSync(":memory:");
  db.exec(schema);
  return {
    prepare(sql) {
      const make = (args) => ({
        bind: (...next) => make(next),
        async run() {
          const r = db.prepare(sql).run(...args);
          return { success: true, meta: { changes: Number(r.changes) } };
        },
        async all() {
          return { results: db.prepare(sql).all(...args) };
        },
        async first() {
          return db.prepare(sql).get(...args) ?? null;
        },
      });
      return make([]);
    },
  };
}
