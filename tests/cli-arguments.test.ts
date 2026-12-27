import { describe, expect, it } from "vitest";
import { parseUsername } from "../src/cli/shared.js";

// parseUsername gets the arguments of `employee:deactivate` and `employee:reset-password`.
describe("parseUsername", () => {
  it.each([
    [["alice"], "alice"],
    [["--", "alice"], "alice"],
    [["--", "-bob"], "-bob"],
    [["--", "--bob"], "--bob"],
  ])("reads the username from %j", (args, username) => {
    expect(parseUsername(args)).toBe(username);
  });

  it.each([[[]], [["--"]], [["-bob"]], [["--help"]], [["alice", "bob"]], [["--", "-bob", "alice"]]])(
    "refuses %j",
    (args) => {
      expect(parseUsername(args)).toBeNull();
    },
  );
});
