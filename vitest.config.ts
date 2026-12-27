import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Password hashing (scrypt) uses much CPU. With a worker per core, tests time out when
    // other programs use the CPU too.
    maxWorkers: "25%",
  },
});
